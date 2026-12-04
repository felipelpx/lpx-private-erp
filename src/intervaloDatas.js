// ─────────────────────────────────────────────────────────────────────────────
// INTERVALO DE DATAS — o filtro por data dos ecrãs de carteira
//
// Há uma só definição de filtro: um intervalo `{de, ate}` em ISO (YYYY-MM-DD),
// com qualquer das pontas vazia a significar "sem limite deste lado". Os
// atalhos ("Este mês", "Próximos 3 meses") não são um segundo modo de filtrar
// — são maneiras de preencher o mesmo intervalo. Esta separação é de propósito:
// a alternativa, guardar um `preset` ao lado das datas, dá sempre o mesmo bug,
// o preset a dizer uma coisa e as datas outra.
//
// As datas comparam-se como texto porque o formato ISO ordena na ordem certa
// (2026-02-01 < 2026-12-01 < 2027-01-01). Nada disto constrói um `Date`, que
// em JS lê "2026-12-01" como UTC e "2026/12/01" como hora local, e com isso
// muda de dia conforme o fuso.
// ─────────────────────────────────────────────────────────────────────────────

const dois = (n) => String(n).padStart(2, "0");

/** A data de hoje em ISO, pela hora local de quem está a olhar. */
export const hojeISO = (d = new Date()) =>
  `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;

/** O último dia do mês de uma data ISO — 29 em fevereiro de ano bissexto. */
export const fimDoMes = (iso) => {
  const [a, m] = String(iso).split("-").map(Number);
  // `new Date(a, m, 0)` é o dia 0 do mês seguinte, ou seja o último deste.
  return `${a}-${dois(m)}-${dois(new Date(a, m, 0).getDate())}`;
};

/**
 * A linha entra no intervalo?
 *
 * Uma linha SEM data nunca entra num intervalo — não se pode afirmar que uma
 * data que não existe está entre duas que existem. Entra só quando não há
 * filtro nenhum. Quem chama tem de contar quantas ficaram de fora e dizê-lo,
 * senão o ecrã esconde linhas em silêncio.
 */
export const dentroDoIntervalo = (iso, { de = "", ate = "" } = {}) => {
  if (!de && !ate) return true;
  if (!iso) return false;
  const d = String(iso).slice(0, 10);
  if (de && d < de) return false;
  if (ate && d > ate) return false;
  return true;
};

/** Há algum limite posto? */
export const temIntervalo = ({ de = "", ate = "" } = {}) => !!(de || ate);

/**
 * Os atalhos. Cada um devolve o intervalo que escreve nas duas caixas — e é
 * só isso que fica guardado.
 */
export const ATALHOS = [
  {
    id: "mes",
    nome: "Este mês",
    intervalo: (hoje) => {
      const [a, m] = hoje.split("-");
      return { de: `${a}-${m}-01`, ate: fimDoMes(hoje) };
    },
  },
  {
    id: "3meses",
    nome: "Próximos 3 meses",
    // De hoje — não do princípio do mês: o que já passou este mês não é "o que
    // aí vem". Até ao fim do terceiro mês, para dezembro+3 dar fim de fevereiro.
    intervalo: (hoje) => {
      const [a, m] = hoje.split("-").map(Number);
      const fim = new Date(a, m - 1 + 2, 1);
      return { de: hoje, ate: fimDoMes(`${fim.getFullYear()}-${dois(fim.getMonth() + 1)}-01`) };
    },
  },
  {
    id: "ano",
    nome: "Este ano",
    intervalo: (hoje) => ({ de: `${hoje.slice(0, 4)}-01-01`, ate: `${hoje.slice(0, 4)}-12-31` }),
  },
  {
    id: "atraso",
    nome: "Já passou",
    // Tudo o que estava previsto para antes de hoje. O estado (Previsto vs
    // Recebido) é o outro filtro e combina-se com este: "Previsto" + "Já
    // passou" é a lista do que está em atraso.
    intervalo: (hoje) => ({ de: "", ate: hojeOntem(hoje) }),
  },
];

/** O dia anterior a uma data ISO, para um "até" que exclui o próprio dia. */
export function hojeOntem(iso) {
  const [a, m, d] = String(iso).split("-").map(Number);
  const x = new Date(a, m - 1, d - 1);
  return `${x.getFullYear()}-${dois(x.getMonth() + 1)}-${dois(x.getDate())}`;
}

/**
 * Qual dos atalhos corresponde ao intervalo que está posto, se algum.
 * Deriva-se do intervalo em vez de se guardar — é isso que impede o botão
 * aceso de discordar das caixas de data.
 */
export const atalhoAtivo = (intervalo, hoje = hojeISO()) => {
  const { de = "", ate = "" } = intervalo || {};
  const igual = (x) => x.de === de && x.ate === ate;
  return ATALHOS.find(a => igual(a.intervalo(hoje)))?.id || null;
};
