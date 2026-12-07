// 1. O byte NUL que deitava abaixo o extrato todo.
// 2. O plano de contas da Traços e Angulos.
//
// O Felipe subiu o extrato da Traços e levou com «unsupported Unicode escape
// sequence · \u0000 cannot be converted to text [22P05]» e "0 movimentos
// inseridos". O Postgres recusa um NUL dentro de um texto, e o PostgREST manda
// o lote todo de uma vez: um caracter invisível numa linha travava as outras
// trezentas.
//
//   node teste-nul-e-tracos.mjs
import { semControlos, semCaracteresInvalidos, datasVaziasANull, escreverTolerante }
  from "./src/escrita.js";
import { categoriasDa, subcategoriasDa, temPlanoProprio } from "./src/categoriasEmpresa.js";
import { EMPRESAS } from "./src/empresas.js";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

const NUL = "\u0000";

console.log("O NUL sai dos textos:");
{
  ok(semControlos(`TRF ${NUL}SEPA`) === "TRF SEPA", "no meio de uma descrição");
  ok(semControlos(`${NUL}`) === "", "sozinho");
  ok(!semControlos(`a${NUL}b`).includes(NUL), "e não fica lá nenhum");
}

console.log("E os outros caracteres de controlo também:");
{
  ok(semControlos("A\u0001B\u001FC") === "ABC", "os de controlo invisíveis");
  ok(semControlos("A\u007FB") === "AB", "o DEL");
}

console.log("Mas o texto a sério fica intacto — isto não é um limpa-acentos:");
{
  ok(semControlos("Transferência Nº 3 — João & Cª") === "Transferência Nº 3 — João & Cª",
     "acentos, travessões e símbolos passam");
  ok(semControlos("CONDOMÍNIO 1.234,56 €") === "CONDOMÍNIO 1.234,56 €", "e os euros também");
  ok(semControlos("linha1\nlinha2\tfim") === "linha1\nlinha2\tfim",
     "mudança de linha e tabulação são espaço a sério, não se tiram");
}

console.log("\nUm movimento inteiro fica limpo, campo a campo:");
{
  const m = semCaracteresInvalidos({
    conta_id: "tracos_bcp", empresa_id: "tracos", banco: "BCP",
    data: "2026-11-28", movimento: `PAGAMENTO${NUL} SERVICOS`, valor: -1234.56,
    saldo: 9876.54, categoria: "", detalhes: `REF${NUL}123`, seq: 10000,
  });
  ok(m.movimento === "PAGAMENTO SERVICOS", `movimento: "${m.movimento}"`);
  ok(m.detalhes === "REF123", `detalhes: "${m.detalhes}"`);
  ok(m.valor === -1234.56 && m.saldo === 9876.54, "os números não são tocados");
  ok(m.data === "2026-11-28", "a data também não");
  ok(m.categoria === "", "e uma string vazia continua vazia, não vira null");
  ok(m.seq === 10000, "nem o seq");
  ok(JSON.stringify(m).includes("\\u0000") === false,
     "e o JSON que vai para o PostgREST já não leva \\u0000");
}

console.log("\nO que está aninhado também (uma coluna jsonb leva o mesmo 22P05):");
{
  const o = semCaracteresInvalidos({ meta: { nota: `x${NUL}y`, tags: [`a${NUL}`, "b"] } });
  ok(o.meta.nota === "xy", "dentro de um objeto");
  ok(o.meta.tags[0] === "a" && o.meta.tags[1] === "b", "e dentro de uma lista");
}

console.log("\nValores que não são texto passam como estão:");
{
  const o = semCaracteresInvalidos({ a: null, b: undefined, c: 0, d: false, e: new Date(0) });
  ok(o.a === null, "null continua null");
  ok(o.b === undefined, "undefined continua undefined");
  ok(o.c === 0 && o.d === false, "o zero e o false não viram string");
  ok(o.e instanceof Date, "uma Date continua uma Date");
}

console.log("\nA escrita partilhada limpa antes de tentar gravar:");
{
  // Antes, o corpo ia com o NUL e a base recusava tudo — e o `escreverTolerante`
  // nem sabia o que tirar, porque não é uma coluna em falta.
  let viu = null;
  const r = await escreverTolerante(async (corpo) => { viu = corpo; return { data: [{ id: 1 }], error: null }; },
    { id: 1, obs: `nota${NUL}`, data_fatura: "" });
  ok(viu.obs === "nota", `o corpo chega limpo: "${viu.obs}"`);
  ok(viu.data_fatura === null, "e a data vazia continua a virar null (as duas coisas convivem)");
  ok(!r.error, "a escrita passa");
}

console.log("\nA ordem das duas limpezas não estraga nada:");
{
  // Uma data em branco é "", e "" não tem controlos; um NUL numa coluna de
  // data seria sempre lixo. As duas são independentes, mas convém prová-lo.
  const o = semCaracteresInvalidos(datasVaziasANull({ data_prevista: "   ", obs: `a${NUL}b` }));
  ok(o.data_prevista === null, "data só com espaços → null");
  ok(o.obs === "ab", "e o texto fica limpo");
}

console.log("\n─── Traços e Angulos ───");
console.log("Passa a ter plano de contas próprio:");
{
  ok(temPlanoProprio("tracos"), "temPlanoProprio('tracos')");
  const emp = EMPRESAS.find(e => e.id === "tracos");
  ok(!!emp, `a empresa existe: ${emp?.nome} (${emp?.projeto})`);
  ok(emp?.grupo === "HDG", `e é do grupo ${emp?.grupo}, como a Admirable e a Infinite`);
}

console.log("\nTem a mesma estrutura das outras duas:");
{
  // `categoriasDa` devolve a LISTA de categorias; as rubricas vêm de
  // `subcategoriasDa`. Da primeira vez tratei-a como um objeto e os testes
  // passaram a comparar índices de array uns com os outros — três ✓ que não
  // verificavam nada.
  const t = categoriasDa("tracos"), a = categoriasDa("adseq"), i = categoriasDa("infinite");
  ok(Array.isArray(t) && t.length === 12, `${t.length} categorias`);
  const inventadas = t.filter(c => !a.includes(c) && !i.includes(c));
  ok(inventadas.length === 0,
     inventadas.length ? `inventadas: ${inventadas.join(", ")}` : "nenhuma categoria inventada");
  const faltam = a.filter(c => i.includes(c)).filter(c => !t.includes(c));
  ok(faltam.length === 0,
     faltam.length ? `faltam: ${faltam.join(", ")}` : "e não falta nenhuma das comuns");
  console.log("    " + t.join(" · "));
}

// Todas as rubricas da Traços, de todas as categorias.
const rubricas = categoriasDa("tracos").flatMap(c => subcategoriasDa("tracos", c));

console.log("\nAs rubricas são as genéricas:");
{
  for (const n of ["Gastos com Obras", "TOC (Contabilidade)", "Inflow - Obra",
                   "IVA", "IRC", "Suprimentos", "Fiscalização", "Outros - Diversos"])
    ok(rubricas.includes(n), `tem «${n}»`);
}

console.log("\nE sem as contrapartes das outras obras:");
{
  for (const n of ["Black Hawk", "Palatine Lisboa", "Caroline Larson", "Magicbiz",
                   "Rumo Decimal", "Parcela Emergente", "Optimist Lion Lda",
                   "Oráculo Sábio Lda", "Vazio Arquitectura Lda",
                   "Rui Lima Cabral Unip. Lda", "Echanted Fields", "ExisteNumero Invest. Imob. Lda"])
    ok(!rubricas.includes(n), `não traz «${n}»`);
  ok(!rubricas.some(x => /Diversos (SC|PA)$/.test(x)),
     "nem «Outros - Diversos SC/PA» — o SC é de Cinq Etoiles e o PA de Paço D'Arcos");
}

console.log("\nCada rubrica da Traços existe mesmo numa das outras duas:");
{
  const outras = new Set([...categoriasDa("adseq").flatMap(c => subcategoriasDa("adseq", c)),
                          ...categoriasDa("infinite").flatMap(c => subcategoriasDa("infinite", c))]);
  const novas = rubricas.filter(r => !outras.has(r));
  ok(novas.length === 0,
     novas.length ? `inventei ${novas.join(", ")}` : `nenhuma inventada (${rubricas.length} rubricas)`);
}

console.log("\nNenhuma rubrica repetida dentro da mesma categoria:");
{
  for (const cat of categoriasDa("tracos")) {
    const subs = subcategoriasDa("tracos", cat);
    const n = new Set(subs.map(x => x.toLowerCase())).size;
    ok(n === subs.length, `${cat}: ${subs.length} rubricas, ${n} distintas`);
  }
}

console.log(mau === 0 ? "\n✅ NUL e Traços OK" : `\n❌ ${mau} falha(s)`);
process.exit(mau ? 1 : 0);
