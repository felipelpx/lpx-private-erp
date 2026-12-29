// ─────────────────────────────────────────────────────────────────────────────
// ORDENAR UMA TABELA PELO CABEÇALHO
//
// Clicar numa coluna ordena por ela; clicar outra vez inverte. Parece trivial
// e tem três armadilhas que dão sempre o mesmo resultado — uma lista que
// parece ordenada e não está:
//
//   1. Números como texto. "1.100,00 €" e "950,00 €" comparados como strings
//      põem o 1.100 ANTES do 950. Os valores têm de ser lidos como números.
//   2. Datas em dd/mm/aaaa. Comparadas como texto, 01/02 vem antes de 15/01.
//      Comparam-se em ISO, que ordena na ordem certa por construção.
//   3. Vazios. Uma fatura sem previsão de pagamento não é "a mais antiga":
//      vai para o fim, suba-se ou desça-se. Senão, inverter a ordem traz
//      para o topo um molho de linhas vazias.
//
// E a ordem tem de ser ESTÁVEL: duas linhas iguais na coluna escolhida têm de
// ficar sempre na mesma ordem relativa, senão a tabela treme ao reordenar.
// ─────────────────────────────────────────────────────────────────────────────

/** Tira acentos e caixa, para "Água" e "agua" ordenarem juntos. */
const texto = (v) => String(v ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Lê um número vindo de "1.234,56 €", 1234.56 ou "1234.56". */
export const numero = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").replace(/[^\d,.-]/g, "");
  if (!s) return null;
  // Formato português: o ponto é milhar e a vírgula é decimal.
  const n = parseFloat(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
};

/** Uma data comparável: ISO fica ISO, dd/mm/aaaa passa a ISO. */
export const data = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/** Os tipos que uma coluna pode ter. */
export const TIPOS = { texto: "texto", numero: "numero", data: "data" };

const valorPara = (tipo, v) =>
  tipo === TIPOS.numero ? numero(v) : tipo === TIPOS.data ? data(v) : texto(v);

const vazio = (x) => x === null || x === undefined || x === "";

/**
 * Ordena uma cópia da lista. Nunca mexe no original.
 *
 * @param linhas  o que está na tabela
 * @param ordem   { coluna, desc } — coluna null devolve a lista como está
 * @param colunas { <coluna>: { tipo, valor } } — `valor` tira o campo da linha
 */
export function ordenar(linhas, ordem, colunas) {
  const { coluna, desc } = ordem || {};
  if (!coluna || !colunas?.[coluna]) return linhas;
  const { tipo = TIPOS.texto, valor } = colunas[coluna];
  const ler = (l) => valorPara(tipo, valor ? valor(l) : l?.[coluna]);
  const sinal = desc ? -1 : 1;

  // O índice entra na comparação para a ordem ser estável: linhas iguais
  // mantêm sempre a posição relativa que tinham.
  return linhas
    .map((l, i) => ({ l, i, v: ler(l) }))
    .sort((a, b) => {
      // Os vazios vão SEMPRE para o fim, suba-se ou desça-se.
      if (vazio(a.v) && vazio(b.v)) return a.i - b.i;
      if (vazio(a.v)) return 1;
      if (vazio(b.v)) return -1;
      let c;
      if (tipo === TIPOS.numero) c = a.v - b.v;
      else c = a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
      return c !== 0 ? c * sinal : a.i - b.i;
    })
    .map(x => x.l);
}

/**
 * O próximo estado ao clicar num cabeçalho: coluna nova começa a subir,
 * a mesma coluna inverte, e o terceiro clique desliga a ordenação (volta à
 * ordem natural da lista).
 */
export function proximaOrdem(ordem, coluna) {
  if (ordem?.coluna !== coluna) return { coluna, desc: false };
  if (!ordem.desc) return { coluna, desc: true };
  return { coluna: null, desc: false };
}

/** A seta a mostrar no cabeçalho. */
export const seta = (ordem, coluna) =>
  ordem?.coluna !== coluna ? "" : ordem.desc ? " ↓" : " ↑";
