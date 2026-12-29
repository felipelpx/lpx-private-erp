// ─────────────────────────────────────────────────────────────────────────────
// EMPRESAS E CONTAS BANCÁRIAS — LPX Private
//
// ÚNICA FONTE DE VERDADE. Alterar aqui propaga para:
//   · Extratos / Caixa Único      (App.jsx → ExtratosView)
//   · Fluxo Futuro                (FluxoFuturo.jsx)
//   · Importar Extrato            (ImportarExtrato.jsx)
//   · Importar Fatura             (ImportarFatura.jsx)
//   · Contas a Pagar              (App.jsx)
//
// CONVENÇÃO DO conta_id:  <empresa.id>_<banco em minúsculas e sem espaços>
//   ex.: "lpx" + "Revolut"  →  "lpx_revolut"
// Se alterares um id de conta, tens de alterar também na base de dados
// (tabelas `contas` e `movimentos`).
// ─────────────────────────────────────────────────────────────────────────────

// Helper: constrói o id da conta a partir do id da empresa + nome do banco.
export const buildContaId = (empresaId, banco) =>
  empresaId + "_" + String(banco).toLowerCase().replace(/\s/g, "");

// ─── Rótulo do banco ─────────────────────────────────────────────────────────
// O nome do banco é CHAVE, não é texto livre: entra no id da conta
// (favcloset_red), está gravado na coluna `banco` de milhares de movimentos, e
// serve para casar contas com o Caixa Único (ver o `norm` no App.jsx, que
// reduz "RED" a "red" e "RED (BCP)" a "redbcp" — não casariam).
//
// Por isso, quando é preciso mostrar o banco de outra maneira, muda-se só o
// RÓTULO e deixa-se a chave em paz. O "RED" é a conta do financiamento no
// Millennium BCP, separada da conta "BCP" da mesma empresa; o rótulo di-lo,
// sem fundir as duas nem mexer em nada do que já está gravado.
const ROTULOS = {
  RED: "RED (BCP)",
};
export const rotuloBanco = (banco) => ROTULOS[banco] || banco || "";

// Definição compacta: para cada empresa, o id, o nome e a lista de bancos.
const DEF = [
  { id: "favcloset", nome: "Favorite Closet",    projeto: "Amadeu 07",           grupo: "LPX", bancos: ["BCP", "RED", "BPI"] },
  { id: "simplify",  nome: "Simplify Rubric",    projeto: "Alto dos 7 Moinhos",  grupo: "LPX", bancos: ["BCP", "RED", "BM"] },
  { id: "enchanted", nome: "Enchanted Vortex",   projeto: "Developer A07",       grupo: "LPX", bancos: ["BCP"] },
  { id: "blessed",   nome: "BlessedLegion",      projeto: "Developer 7M",        grupo: "LPX", bancos: ["BCP", "Revolut"] },
  { id: "pearl",     nome: "Pearl Syntax",       projeto: "Aura Properties",     grupo: "LPX", bancos: ["BCP", "Revolut"] },
  { id: "genero",    nome: "Genero Prudente",    projeto: "Maria Pia",           grupo: "LPX", bancos: ["BCP", "LPX"] },
  { id: "fluffy",    nome: "Fluffy Rithm",       projeto: "Tax SPV",             grupo: "LPX", bancos: ["BCP", "Revolut"] },
  { id: "adseq",     nome: "Admirable Sequence", projeto: "Cinq Etoiles",        grupo: "HDG", bancos: ["BCP", "RED"] },
  { id: "infinite",  nome: "Infinite Change",    projeto: "Paço D'arcos",        grupo: "HDG", bancos: ["BCP", "RED"] },
  { id: "tracos",    nome: "Traços e Angulos, Lda", projeto: "soc. Farmaceutica", grupo: "HDG", bancos: ["BCP"] },
  // Av. da Igreja 68 — a Meridiano é a holding e a Spiral Treasure a SPV que
  // adquire o imóvel. A LPX Private entra por quota na Meridiano.
  { id: "meridiano", nome: "Meridiano Radioso",  projeto: "Holding Av Igreja",   grupo: "LPX", bancos: ["BCP"] },
  { id: "spiral",    nome: "Spiral Treasure",    projeto: "SPV Av Igreja",       grupo: "LPX", bancos: ["BCP"] },
  { id: "offtopic",  nome: "Off Topic, Lda",     projeto: "",                    grupo: "LPX", bancos: ["BCP"] },
  { id: "lpx",       nome: "LPX Private",        projeto: "Holding",             grupo: "LPX", bancos: ["BCP", "Revolut", "CGD", "BPI"] },
];

// ─── GRUPOS ──────────────────────────────────────────────────────────────────
// Cada empresa pertence a um grupo. Para acrescentar um grupo novo basta usar
// outro valor em `grupo` acima e registá-lo em GRUPOS_INFO.
export const GRUPOS_INFO = {
  LPX: { nome: "LPX",  descricao: "Grupo LPX",             cor: "#091C2A" },
  HDG: { nome: "HDG",  descricao: "Grupo HDG",             cor: "#2C4A63" },
};

// Lista de grupos existentes, pela ordem em que aparecem em DEF
export const GRUPOS = [...new Set(DEF.map((e) => e.grupo))];

// Nome apresentado na interface: razão social + projeto entre parênteses.
export const nomeCompleto = (e) => e.projeto ? `${e.nome} (${e.projeto})` : e.nome;

// Agrupa uma lista de empresas por grupo, preservando a ordem de GRUPOS.
export const agruparPorGrupo = (empresas) =>
  GRUPOS
    .map((g) => ({ grupo: g, info: GRUPOS_INFO[g] || { nome: g, cor: "#7E8388" },
                   empresas: empresas.filter((e) => e.grupo === g) }))
    .filter((bloco) => bloco.empresas.length > 0);



// Forma completa usada pelo App / Extratos / Fluxo Futuro.
// Saldos a zero — a app passa a ler o saldo real do último movimento importado.
export const EMPRESAS = DEF.map((e) => ({
  id: e.id,
  nome: nomeCompleto(e),             // apresentado na UI (sem parênteses vazios)
  razaoSocial: e.nome,               // razão social isolada
  grupo: e.grupo,
  nipc: "",
  projeto: e.projeto,
  contas: e.bancos.map((banco) => ({
    id: buildContaId(e.id, banco),
    banco,
    iban: "",
    saldo: 0,
    sheet: `${e.nome} ${banco}`, // nome da folha no Excel de importação
  })),
}));

// Forma usada pelo ecrã "Importar Extrato" (lista de bancos por empresa).
export const EMPRESAS_IMPORT = DEF.map((e) => ({
  id: e.id,
  grupo: e.grupo,
  nome: nomeCompleto(e),
  contas: e.bancos,
}));

// Forma simples (id + nome) usada pelo ecrã "Importar Fatura".
export const EMPRESAS_SIMPLE = DEF.map((e) => ({ id: e.id, grupo: e.grupo, nome: nomeCompleto(e) }));

// Lista de projetos (usada nos filtros de Fotos e Comercial)
export const PROJETOS = DEF.map((e) => ({ id: e.id, projeto: e.projeto, empresa: e.nome, grupo: e.grupo }));

// Cores por banco (usadas nos chips da UI).
export const BANCO_COLORS = {
  "BCP": "#002FA7",
  "RED": "#D93B3B",
  "Revolut": "#6772E5",
  "CGD": "#00A859",
};

export default EMPRESAS;

// ─── Da fração para a empresa ───────────────────────────────────────────────
// A tabela `fracoes` identifica o projeto por NOME, numa coluna de texto, e o
// mesmo projeto aparece lá escrito de várias maneiras: "Favorite Closet",
// "Amadeu 07", "Favorite Closet (Amadeu 07)". Isto resolve as variantes todas
// para o id da empresa.
//
// Interessa porque o acesso no ERP é POR EMPRESA — um investidor vê os
// projetos que lhe foram atribuídos. Sem esta ponte não havia como dizer de
// quem é uma fração, e portanto não havia como dar a um investidor o CPCV do
// projeto dele sem lhe dar os dos outros.
export const nomesDoProjeto = (e) => [
  e?.nome, e?.projeto, e?.razaoSocial,
  e?.projeto && e?.nome ? `${e.nome} (${e.projeto})` : null,
].filter(Boolean).map((x) => String(x).trim().toLowerCase());

export function empresaDoProjeto(projeto) {
  const k = String(projeto || "").trim().toLowerCase();
  if (!k) return null;
  const e = EMPRESAS.find((x) => nomesDoProjeto(x).includes(k));
  return e ? e.id : null;
}

// Nome legível de uma empresa a partir do id, do nome ou do projeto.
// Usado pelo Fluxo Futuro e pelo Contas a Pagar.
const POR_ID = Object.fromEntries(EMPRESAS.map((e) => [e.id, e]));
export function labelEmpresa(v) {
  if (!v) return "(sem empresa)";
  const e = POR_ID[v] || EMPRESAS.find((x) => x.nome === v || x.projeto === v);
  return e ? e.nome : v;
}
