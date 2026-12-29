// F5 — o painel que tira os anexos de dentro da base, no browser.
//
// Este painel mexe nos ficheiros das faturas em ciclo, e tem duas maneiras de
// correr mal sem dar erro nenhum:
//
//   · o «Parar» não parar, porque o ciclo corre dentro de um fecho que foi
//     criado quando se carregou no «Migrar» e nunca vê o estado novo;
//   · uma fatura que falha voltar a sair na consulta seguinte, e o painel
//     andar à roda sobre a mesma para sempre.
//
// Nenhuma das duas se vê a ler o código com atenção — eu escrevi a primeira.
// Por isso isto corre mesmo, num browser, com um Supabase de mentira que conta
// o que lhe fizeram.
//
//   node teste-migrar-anexos-ecra.mjs
import { build } from "esbuild";
import { writeFileSync, mkdtempSync, existsSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";
import { chromium } from "playwright";

const SAIDA = existsSync("/mnt/user-data/outputs") ? "/mnt/user-data/outputs" : "/tmp";
const dir = mkdtempSync(join(process.cwd(), "node_modules", ".mig-"));

// Um Supabase de mentira com faturas a sério por migrar. Guarda em
// `window.__diario` tudo o que lhe pedem, e deixa o teste decidir quantas
// faturas há, quais falham e quanto tempo cada envio demora.
writeFileSync(join(dir, "stub-supabase.js"), `
const PDF = "data:application/pdf;base64," + btoa("%PDF-1.4 teste");
window.__diario = [];
window.__cfg = window.__cfg || { total: 12, falham: [], atraso: 0, semColuna: false };

// O estado das faturas, igualzinho ao da base: quem já tem caminho está migrado.
window.__linhas = Array.from({ length: window.__cfg.total }, (_, i) => ({
  id: "f" + String(i + 1).padStart(3, "0"),
  anexo_nome: "fatura-" + (i + 1) + ".pdf",
  anexo_b64: PDF,
  anexo_caminho: null,
}));

const porMigrar = () => window.__linhas.filter(l => !l.anexo_caminho && l.anexo_b64);

function consulta(tabela) {
  const f = { tabela, _count: false, _de: 0, _ate: 999 };
  const api = {
    select: (c, o) => { if (o && o.count) f._count = true; return api },
    is: () => api, neq: () => api, eq: (col, v) => { f._id = v; return api },
    order: () => api,
    range: (de, ate) => { f._de = de; f._ate = ate; return api },
    update: (campos) => { f._update = campos; return api },
    then: (res) => Promise.resolve(resolver(f)).then(res),
  };
  return api;
}

function resolver(f) {
  if (window.__cfg.semColuna)
    return { data: null, error: { message: 'column faturas.anexo_caminho does not exist' } };

  if (f._update) {
    window.__diario.push("update:" + Object.keys(f._update).join("+") + ":" + f._id);
    const l = window.__linhas.find(x => x.id === f._id);
    if (l) Object.assign(l, f._update);
    return { data: [{ id: f._id }], error: null };
  }
  if (f._count) {
    window.__diario.push("contar");
    return { data: null, count: porMigrar().length, error: null };
  }
  const fatia = porMigrar().slice(f._de, f._ate + 1);
  window.__diario.push("ler:" + f._de + "-" + f._ate + ":" + fatia.length);
  return { data: fatia.map(l => ({ ...l })), error: null };
}

export const supabase = {
  from: (t) => consulta(t),
  storage: { from: () => ({
    upload: async (caminho) => {
      window.__diario.push("upload:" + caminho);
      if (window.__cfg.atraso) await new Promise(r => setTimeout(r, window.__cfg.atraso));
      const id = caminho.split("/")[1];
      if (window.__cfg.falham.includes(id)) return { error: { message: "ficheiro recusado" } };
      return { error: null };
    },
    createSignedUrl: async (c) => ({ data: { signedUrl: "https://sig/" + c }, error: null }),
  }) },
  channel: () => ({ on() { return this }, subscribe() { return this } }),
  removeChannel: () => {},
  auth: { getSession: () => Promise.resolve({ data: { session: null } }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
export default supabase;`);

writeFileSync(join(dir, "entrada.jsx"), `
import React from "react";
import { createRoot } from "react-dom/client";
import MigrarAnexos from "SRC/MigrarAnexos.jsx";
createRoot(document.getElementById("r")).render(
  React.createElement("div", { style:{ fontFamily:"system-ui,-apple-system,sans-serif", padding:16, maxWidth:760 } },
    React.createElement(MigrarAnexos, null)));
`.replace(/SRC\//g, pathToFileURL(join(process.cwd(), "src")).pathname + "/"));

await build({
  entryPoints: [join(dir, "entrada.jsx")], bundle: true, outfile: join(dir, "app.js"),
  jsx: "automatic", logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "s", setup(b) {
    b.onResolve({ filter: /(^|\/)supabase\.js$/ }, () => ({ path: join(dir, "stub-supabase.js") }));
  } }],
});
writeFileSync(join(dir, "i.html"),
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#FCF3EB"><div id="r"></div><script src="app.js"></script>`);

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

const navegador = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const url = pathToFileURL(join(dir, "i.html")).href;

/** Abre o painel com uma configuração e devolve a página. */
async function abrir(cfg) {
  const p = await navegador.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
  p.on("pageerror", e => { console.log("  [pageerror]", e.message); mau++; });
  await p.addInitScript(c => { window.__cfg = c; },
    { total: 12, falham: [], atraso: 0, semColuna: false, ...cfg });
  await p.goto(url);
  await p.waitForTimeout(400);
  return p;
}

console.log("O painel, parado:");
{
  const p = await abrir({});
  const t = await p.locator("#r").innerText();
  ok(/Anexos guardados dentro da base/.test(t), "diz o que é");
  ok(/12/.test(t), "e quantos faltam (12)");
  ok(/Migrar 12/.test(t), "o botão diz quantos vai migrar");
  await p.screenshot({ path: join(SAIDA, "migrar-anexos.png") });
  await p.close();
}

console.log("\nMigrar até ao fim:");
{
  const p = await abrir({});
  await p.getByRole("button", { name: /Migrar 12/ }).click();
  await p.waitForFunction(() => !document.body.innerText.includes("A migrar…"), null, { timeout: 15000 });
  const t = await p.locator("#r").innerText();
  const d = await p.evaluate(() => window.__diario);

  ok(/Nada por migrar/.test(t), "no fim já não há nada por migrar");
  ok(/migradas agora\s*\n?\s*12\b/i.test(t), "e diz que migrou 12");
  ok(d.filter(x => x.startsWith("upload:")).length === 12, "enviou 12 ficheiros, nem mais nem menos");

  // A ordem dos passos, para a primeira fatura. Se o base64 fosse largado
  // antes de o caminho estar gravado, uma falha aqui deixava-a sem anexo.
  const ordem = d.filter(x => /f001/.test(x));
  ok(ordem[0].startsWith("upload:") && /anexo_caminho/.test(ordem[1]) && /anexo_b64/.test(ordem[2]),
    `ficheiro → caminho → largar o base64 (${ordem.join(" → ")})`);

  const sobram = await p.evaluate(() => window.__linhas.filter(l => !l.anexo_caminho).length);
  ok(sobram === 0, "nenhuma fatura ficou para trás");
  const semAnexo = await p.evaluate(() => window.__linhas.filter(l => !l.anexo_caminho && !l.anexo_b64).length);
  ok(semAnexo === 0, "e NENHUMA ficou sem anexo em sítio nenhum");
  await p.close();
}

console.log("\nO «Parar» pára mesmo:");
{
  // Com 40 faturas e um atraso em cada envio, há tempo de carregar em Parar a
  // meio. Era aqui que o meu primeiro `useState` falhava em silêncio: o botão
  // mudava de cor e a migração seguia até ao fim na mesma.
  const p = await abrir({ total: 40, atraso: 120 });
  await p.getByRole("button", { name: /Migrar 40/ }).click();
  await p.waitForTimeout(700);
  await p.getByRole("button", { name: "Parar" }).click();
  await p.waitForFunction(() => !document.body.innerText.includes("A migrar…"), null, { timeout: 15000 });

  const feitas = await p.evaluate(() => window.__linhas.filter(l => l.anexo_caminho).length);
  ok(feitas > 0, `migrou algumas antes de parar (${feitas})`);
  ok(feitas < 40, `e parou mesmo — ficaram ${40 - feitas} por fazer`);

  // E o que ficou a meio ficou inteiro: nem uma sem anexo.
  const semAnexo = await p.evaluate(() => window.__linhas.filter(l => !l.anexo_caminho && !l.anexo_b64).length);
  ok(semAnexo === 0, "e nenhuma das que estavam a meio perdeu o anexo");

  const t = await p.locator("#r").innerText();
  ok(/Migrar \d+/.test(t), "o botão volta a oferecer o que falta, para continuar depois");
  await p.close();
}

console.log("\nUma fatura que falha não põe isto à roda:");
{
  // Se a que falha voltasse a sair na consulta seguinte, o ciclo repetia-a
  // para sempre: o painel ficava «a migrar» sem nunca acabar e a enviar o
  // mesmo ficheiro milhares de vezes.
  const p = await abrir({ total: 6, falham: ["f003"] });
  await p.getByRole("button", { name: /Migrar 6/ }).click();
  await p.waitForFunction(() => !document.body.innerText.includes("A migrar…"), null, { timeout: 15000 });

  const d = await p.evaluate(() => window.__diario);
  const tentativas = d.filter(x => x === "upload:faturas/f003/fatura-3.pdf").length;
  ok(tentativas === 1, `tentou a f003 uma vez só (${tentativas})`);

  const t = await p.locator("#r").innerText();
  ok(/1 ficaram por migrar|1 ficar/.test(t), "diz que uma ficou por migrar");
  ok(/f003/.test(t) && /ficheiro recusado/.test(t), "nomeia-a e diz porquê");
  ok(/continuam a funcionar como estão/.test(t),
    "e garante que a fatura não se estragou — continua a abrir, só não mudou de sítio");

  const migradas = await p.evaluate(() => window.__linhas.filter(l => l.anexo_caminho).length);
  ok(migradas === 5, `as outras 5 passaram à mesma (${migradas})`);
  await p.close();
}

console.log("\nSe a migração da base ainda não foi corrida:");
{
  const p = await abrir({ semColuna: true });
  const t = await p.locator("#r").innerText();
  ok(/anexos-storage\.sql/.test(t),
    "diz exactamente o que falta correr, em vez de mostrar a mensagem crua do Postgres");
  ok(!/Migrar \d/.test(t), "e não oferece um botão que não ia dar em nada");
  await p.close();
}

await navegador.close();
console.log(mau === 0 ? `\n✓ tudo certo · imagem em ${SAIDA}/migrar-anexos.png\n` : `\n✗ ${mau} problema(s)\n`);
process.exit(mau === 0 ? 0 : 1);
