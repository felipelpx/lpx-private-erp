// F2, F3 e F4 no browser.
//
// A lógica já está provada à parte (teste-conciliacao). O que só se vê a
// correr é o encaixe, e é aí que estão os erros caros:
//
//   F4 — marcar como paga tem de gravar o movimento ESCOLHIDO, e tem de dar
//        para passar sem escolher nenhum (o extrato pode não estar importado).
//   F3 — as previsões guardam a data em `data_inicio` e o painel fala em
//        `data`. Se a conversão falhar, nada conta como vencido, a lista vem
//        vazia e parece que está tudo em dia.
//   F2 — só as linhas da CARTEIRA podem receber anexo. Uma linha "FLUXO" é
//        uma previsão: não existe na tabela dos recebíveis.
//
//   node teste-f2-f3-f4-ecra.mjs
import { build } from "esbuild";
import { comCauda } from "./testes/stubHooks.mjs";
import { writeFileSync, mkdtempSync, existsSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";
import { chromium } from "playwright";

const SAIDA = existsSync("/mnt/user-data/outputs") ? "/mnt/user-data/outputs" : "/tmp";
const dir = mkdtempSync(join(process.cwd(), "node_modules", ".f234-"));

const HOJE = "2026-12-29";

// Duas saídas do banco: uma é claramente o pagamento da fatura da EDP.
const MOVS = [
  { id:"m1", conta_id:"favcloset_bcp", empresa_id:"favcloset", banco:"BCP", data:"2026-12-10",
    movimento:"PAG EDP COMERCIAL FT451", valor:-1200, detalhes:"" },
  { id:"m2", conta_id:"favcloset_bcp", empresa_id:"favcloset", banco:"BCP", data:"2026-12-03",
    movimento:"TRF EMPREITADA BENFICA PINTURA", valor:-4312.8, detalhes:"" },
];

writeFileSync(join(dir, "stub-supabase.js"), `
window.__up = [];
const r = { data: [], error: null };
const q = { select:()=>q, insert:()=>q, update:()=>q, upsert:()=>q, delete:()=>q, eq:()=>q, in:()=>q,
  is:()=>q, neq:()=>q, lt:()=>q, gte:()=>q, lte:()=>q, order:()=>q, limit:()=>q, range:()=>q,
  single:()=>Promise.resolve(r), maybeSingle:()=>Promise.resolve(r), then:(f)=>Promise.resolve(r).then(f) };
export const supabase = { from:()=>q,
  storage:{ from:()=>({
    upload: async (caminho)=>{ window.__up.push(caminho); return { error:null }; },
    createSignedUrl: async (c)=>({ data:{ signedUrl:"https://sig/"+c }, error:null }) }) },
  channel:()=>({on(){return this},subscribe(){return this}}), removeChannel:()=>{},
  auth:{ getSession:()=>Promise.resolve({data:{session:null}}), onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}) } };
export default supabase;`);

writeFileSync(join(dir, "stub-hooks.js"), comCauda(`
export const useFaturas = () => ({ faturas: [], loading:false });
export const lerAnexo = async () => "";
export const lerMovimentosParaConciliar = async () => ${JSON.stringify(MOVS)};
export const lerSaidasDoPeriodo = async () => ${JSON.stringify(MOVS)};
export const useRecebiveis = () => ({ recebiveis: window.__receb || [], loading:false,
  addRecebivel: async()=>({}),
  updateRecebivel: async(id, campos)=>{ window.__updR.push({id, campos}); return { data:[{id}], error:null }; },
  deleteRecebivel: async()=>({}) });
export const usePagamentosExtras = () => ({ pagamentosExtras: [], loading:false,
  addPagamento: async()=>({}), updatePagamento: async()=>({}), deletePagamento: async()=>({}) });
`));

const FATURAS = [
  { id:"f1", empresa:"favcloset", projeto:"Amadeu 07", fatura:"FT 2026/451", fornecedor:"EDP Comercial",
    categoria:"Energia", valor:1200, vencimento:"2026-12-08", previsao_pagamento:"2026-12-10",
    status:"Pendente em dia", anexo_nome:"edp.pdf", anexo_caminho:"faturas/f1/edp.pdf" },
  { id:"f2", empresa:"favcloset", projeto:"Amadeu 07", fatura:"FT 2026/9", fornecedor:"Seguros Lda",
    categoria:"Seguros", valor:500, vencimento:"2026-11-02", previsao_pagamento:"2026-11-05",
    status:"Pago", anexo_nome:"seg.pdf", anexo_caminho:"faturas/f2/seg.pdf" },
  { id:"f3", empresa:"favcloset", projeto:"Amadeu 07", fatura:"FT 2026/10", fornecedor:"Obras Lda",
    categoria:"Obra", valor:900, vencimento:"2026-11-03", previsao_pagamento:"2026-11-06",
    status:"Pago", anexo_nome:"obr.pdf", anexo_caminho:"faturas/f3/obr.pdf", movimento_id:"mX" },
];

const RECEB = [
  { id:"r1", empresa:"favcloset", descricao:"Venda fração B", cliente:"Cliente A", valor:180000,
    data_prevista:"2027-01-15", status:"Previsto" },
  { id:"r2", empresa:"favcloset", descricao:"Comissão", cliente:"Cliente B", valor:4000,
    data_prevista:"2026-12-20", status:"Previsto", anexo_nome:"recibo.pdf", anexo_caminho:"recebiveis/r2/recibo.pdf" },
];

// Previsões em aberto: uma vencida e já paga no banco, uma vencida sem par,
// uma futura. Guardam a data em `data_inicio`.
const PREV = [
  { id:"p1", empresa:"favcloset", tipo:"saida", status:"Previsto", valor:4312.8,
    data_inicio:"2026-11-30", descricao:"Empreitada Benfica pintura" },
  { id:"p2", empresa:"favcloset", tipo:"saida", status:"Previsto", valor:150,
    data_inicio:"2026-10-01", descricao:"Despesa avulsa" },
  { id:"p3", empresa:"favcloset", tipo:"saida", status:"Previsto", valor:900,
    data_inicio:"2027-03-10", descricao:"Seguro multirriscos" },
];

writeFileSync(join(dir, "entrada.jsx"), `
import React from "react";
import { createRoot } from "react-dom/client";
import { ContasPagar } from "SRC/App.jsx";
import ContasReceber from "SRC/ContasReceber.jsx";
import PrevisoesSemFatura from "SRC/PrevisoesSemFatura.jsx";
import { EMPRESAS } from "SRC/empresas.js";
window.__updates = []; window.__updR = [];
window.__receb = ${JSON.stringify(RECEB)};
const nomeEmp = (id) => (EMPRESAS.find(e=>e.id===id)||{}).nome || id;
function App(){
  const [qual, setQual] = React.useState(location.hash.slice(1) || "pagar");
  React.useEffect(()=>{ const h=()=>setQual(location.hash.slice(1)); addEventListener("hashchange",h); return ()=>removeEventListener("hashchange",h); },[]);
  if (qual === "receber")
    return React.createElement(ContasReceber, { currentUser:{ id:"u", role:"admin" } });
  if (qual === "prev")
    return React.createElement(PrevisoesSemFatura, { aberto:true, hoje:${JSON.stringify(HOJE)},
      previsoes: ${JSON.stringify(PREV)}.map(p=>({...p, data:p.data_inicio})),
      movimentos: ${JSON.stringify(MOVS)}, nomeEmpresa: nomeEmp,
      onConverter:(p)=>{ window.__conv = p.id; }, onFechar:()=>{} });
  return React.createElement(ContasPagar, { canEdit:true, EMPRESAS, faturas:${JSON.stringify(FATURAS)},
    setFaturas:()=>{}, addFatura: async()=>({}),
    updateFatura: async(id, campos)=>{ window.__updates.push({id, campos}); return { data:[{id}], error:null }; },
    deleteFatura: async()=>({}) });
}
createRoot(document.getElementById("r")).render(
  React.createElement("div", { style:{ fontFamily:"system-ui,-apple-system,sans-serif", padding:14 } },
    React.createElement(App, null)));
`.replace(/SRC\//g, pathToFileURL(join(process.cwd(), "src")).pathname + "/"));

await build({
  entryPoints: [join(dir, "entrada.jsx")], bundle: true, outfile: join(dir, "app.js"),
  jsx: "automatic", logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "s", setup(b) {
    b.onResolve({ filter: /(^|\/)supabase\.js$/ }, () => ({ path: join(dir, "stub-supabase.js") }));
    b.onResolve({ filter: /(^|\/)hooks\.js$/ },    () => ({ path: join(dir, "stub-hooks.js") }));
  } }],
});
writeFileSync(join(dir, "i.html"),
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#FCF3EB"><div id="r"></div><script src="app.js"></script>`);

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };
const base = pathToFileURL(join(dir, "i.html")).href;

const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const p = await b.newPage({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: 2 });
const avisos = [];
p.on("pageerror", e => { console.log("  [pageerror]", e.message); mau++; });
p.on("dialog", async d => { avisos.push(d.message()); await d.dismiss(); });

const ir = async (h) => { await p.goto(base + "#" + h); await p.reload(); await p.waitForTimeout(700); };
const linha = (t) => p.locator("tr").filter({ hasText: t });

/* ───────────────────────────── F4 ───────────────────────────── */
console.log("F4 — ao marcar como paga, escolher o lançamento do banco:");
await ir("pagar");
{
  ok(await linha("Seguros Lda").getByText("por conciliar").count() === 1,
    "uma fatura paga sem lançamento mostra-se «por conciliar»");
  ok(await linha("Obras Lda").getByText("por conciliar").count() === 0,
    "e uma já conciliada, não");

  await linha("EDP Comercial").locator("button", { hasText: "✓€" }).first().click();
  await p.waitForTimeout(500);
  const t = await p.locator("body").innerText();
  ok(/qual o lançamento do banco/i.test(t), "abre a janela em vez de perguntar «confirmas?» duas vezes");
  ok(/PAG EDP COMERCIAL FT451/.test(t), "e mostra a saída do extrato que corresponde");
  ok(/muito provável/i.test(t), "dada como muito provável — valor ao cêntimo e no próprio dia");
  ok(!/TRF EMPREITADA/.test(t), "a saída de 4.312,80 € não aparece: não se parece nada com esta fatura");
  await p.screenshot({ path: join(SAIDA, "f4-conciliar.png") });

  // Gravar SEM escolher: o extrato pode ainda não estar importado, e obrigar
  // a conciliar nessa altura impedia registar um pagamento que aconteceu.
  await p.getByRole("button", { name: "Pagar sem indicar" }).click();
  await p.waitForTimeout(300);
  let ups = await p.evaluate(() => window.__updates);
  ok(ups.length === 1 && ups[0].campos.status === "Pago", "«Pagar sem indicar» marca como paga");
  ok(ups[0].campos.movimento_id === null, "e deixa o movimento por preencher, em vez de inventar um");
}
{
  await ir("pagar");
  await linha("EDP Comercial").locator("button", { hasText: "✓€" }).first().click();
  await p.waitForTimeout(500);
  const botaoAntes = await p.getByRole("button", { name: "Pagar e conciliar" }).isDisabled();
  ok(botaoAntes, "sem escolher nada, «Pagar e conciliar» está desligado");

  await p.locator("button", { hasText: "PAG EDP COMERCIAL" }).first().click();
  await p.getByRole("button", { name: "Pagar e conciliar" }).click();
  await p.waitForTimeout(300);
  const ups = await p.evaluate(() => window.__updates);
  ok(ups[0]?.campos.movimento_id === "m1", "escolhido o lançamento, é ESSE que fica gravado");
  ok(ups[0]?.campos.status === "Pago", "junto com o estado, numa escrita só");
}

/* ───────────────────────────── F3 ───────────────────────────── */
console.log("\nF3 — as previsões sem fatura, visíveis e filtráveis:");
await ir("prev");
{
  const t = await p.locator("#r").innerText();
  ok(/Previsões sem fatura/.test(t), "o painel abre");
  ok(/Vencidas \(2\)/.test(t), "conta 2 vencidas — a conversão de data_inicio para data funcionou");
  ok(/Já parecem pagas \(1\)/.test(t), "e 1 que já parece paga no banco (o X2)");
  ok(/Todas \(3\)/.test(t), "de 3 em aberto");

  ok(/já parece paga/i.test(t) && /TRF EMPREITADA BENFICA PINTURA/.test(t),
    "a empreitada aparece com a saída do extrato ao lado");
  ok(!/Seguro multirriscos/.test(t), "e a previsão de março não entra: ainda não venceu");
  await p.screenshot({ path: join(SAIDA, "f3-previsoes.png") });

  // A que já parece paga vem primeiro: é a que está a estragar o saldo.
  const ordem = await p.locator("#r div").filter({ hasText: /^(Empreitada|Despesa avulsa)/ }).allInnerTexts();
  ok((ordem[0] || "").startsWith("Empreitada"), "as que já parecem pagas vêm no topo");

  await p.getByRole("button", { name: /Já parecem pagas/ }).click();
  await p.waitForTimeout(200);
  ok(!(await p.locator("#r").innerText()).includes("Despesa avulsa"),
    "o filtro «já parecem pagas» deixa só essa");

  await p.getByRole("button", { name: /^Todas/ }).click();
  await p.waitForTimeout(200);
  ok((await p.locator("#r").innerText()).includes("Seguro multirriscos"),
    "e «Todas» mostra também as que ainda não venceram");

  await p.getByPlaceholder("Procurar…").fill("empreit");
  await p.waitForTimeout(250);
  const t2 = await p.locator("#r").innerText();
  ok(/Empreitada/.test(t2) && !/Despesa avulsa/.test(t2), "a pesquisa filtra pela descrição");
}

/* ───────────────────────────── F2 ───────────────────────────── */
console.log("\nF2 — o documento emitido em Contas a Receber:");
await ir("receber");
{
  ok(await linha("Comissão").getByTitle(/^Ver /).count() === 1, "o recebível com recibo mostra o 📎");
  ok(await linha("Venda fração B").getByTitle(/Sem fatura\/recibo/).count() === 1,
    "e o que não tem, mostra o 📎+ a pedi-lo");

  await linha("Venda fração B").getByTitle(/Sem fatura\/recibo/)
    .locator("xpath=preceding-sibling::input[@type='file'][1]")
    .setInputFiles({ name: "Recibo Nº 12.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await p.waitForTimeout(600);

  const envios = await p.evaluate(() => window.__up);
  const ups = await p.evaluate(() => window.__updR);
  ok(envios[0] === "recebiveis/r1/Recibo-N-12.pdf",
    `vai para a pasta dos RECEBÍVEIS, não para a das faturas (${envios[0]})`);
  ok(ups.length === 1 && ups[0].id === "r1" && ups[0].campos.anexo_caminho === envios[0],
    "e o recebível fica com o caminho");
  ok(avisos.length === 0, "sem avisos");
  await p.screenshot({ path: join(SAIDA, "f2-contas-receber.png") });
}

await b.close();
console.log(mau === 0 ? `\n✓ tudo certo · imagens em ${SAIDA}\n` : `\n✗ ${mau} problema(s)\n`);
process.exit(mau === 0 ? 0 : 1);
