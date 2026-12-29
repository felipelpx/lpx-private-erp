// Estados de uma fatura no Contas a Pagar.
// Fonte única: o formulário, os filtros, o Fluxo Futuro e o BI leem daqui.
export const STATUS_FATURA = [
  "Pagamento bloqueado",
  "Pendente atrasado",
  "Pendente em dia",
  "Lançado no banco",
  "Pago",
];

// Estados usados antes desta lista. Continuam a aparecer nas faturas antigas —
// traduzem-se para o equivalente novo em vez de se perderem.
const LEGADO = {
  "Pendente": "Pendente em dia",
  "Aprovada": "Pendente em dia",
  "Vencida": "Pendente atrasado",
  "Paga": "Pago",
  "Em disputa": "Pagamento bloqueado",
  "Rejeitada": "Pagamento bloqueado",
};

export const STATUS_STYLES = {
  "Pagamento bloqueado": { bg: "#fdf4ff", text: "#5A4A7A", border: "#e9d5ff" },
  "Pendente atrasado":   { bg: "#FBEDEB", text: "#A93226", border: "#EFCFC9" },
  "Pendente em dia":     { bg: "#FBF6EC", text: "#A8762F", border: "#E3CE9F" },
  "Lançado no banco":    { bg: "#EDF1F5", text: "#1F3A52", border: "#CBDAE5" },
  "Pago":                { bg: "#EFF5F1", text: "#1F7A54", border: "#C9E3D5" },
};

const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Estado a mostrar: traduz o legado e marca como atrasado o que passou da data.
// A fatura guardada não é alterada — só a leitura.
// Normaliza para comparar: sem espaços extra, sem acentos, minúsculas.
// Protege contra "PAGO", "pago ", "Pagas" e variantes vindas de importações.
const chave = (t) => String(t || "")
  .trim()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase();

const POR_CHAVE = {};
STATUS_FATURA.forEach(s => { POR_CHAVE[chave(s)] = s; });
Object.entries(LEGADO).forEach(([antigo, novo]) => { POR_CHAVE[chave(antigo)] = novo; });
// Variantes soltas que aparecem em ficheiros importados
Object.assign(POR_CHAVE, {
  "pagas": "Pago", "pagos": "Pago", "liquidado": "Pago", "liquidada": "Pago",
  "pendentes": "Pendente em dia", "por pagar": "Pendente em dia",
  "cancelado": "Pagamento bloqueado", "cancelada": "Pagamento bloqueado",
});

export function statusFatura(f) {
  if (!f) return "Pendente em dia";
  const s = POR_CHAVE[chave(f.status)] || "Pendente em dia";
  if (s === "Pendente em dia") {
    const venc = f.previsao_pagamento || f.vencimento;
    if (venc && String(venc).slice(0, 10) < hojeISO()) return "Pendente atrasado";
  }
  return s;
}

export const faturaPaga = (f) => statusFatura(f) === "Pago";

// Em aberto = ainda sai dinheiro por ela (inclui bloqueadas e já lançadas no banco)
export const faturaEmAberto = (f) => !faturaPaga(f);

export const faturaAtrasada = (f) => statusFatura(f) === "Pendente atrasado";

/**
 * VENCIDA, na definição que a Juliana pediu (P1, 17/12/2026):
 *
 *     previsão de pagamento anterior a hoje  E  status diferente de Pago.
 *
 * Difere em duas coisas do `faturaAtrasada` que já cá estava, e as duas são
 * de propósito:
 *
 * 1. Olha SÓ para `previsao_pagamento`. O `statusFatura` cai para o
 *    `vencimento` da fatura quando não há previsão — e o pedido diz, com
 *    todas as letras, para não usar a data da fatura nem o vencimento dela.
 *    Uma fatura sem previsão de pagamento não está vencida: está por marcar.
 *
 * 2. Conta qualquer status menos Pago. O `statusFatura` só promove a
 *    "Pendente atrasado" o que já estava "Pendente em dia", por isso uma
 *    fatura bloqueada com a previsão passada não aparecia em lado nenhum.
 *
 * Fica à parte do `statusFatura` por um motivo: aquele devolve UM estado, o
 * que se mostra na coluna. Uma fatura bloqueada e vencida tem de continuar a
 * dizer "Pagamento bloqueado" na coluna e a contar como vencida no filtro e
 * no cartão. São perguntas diferentes, e cada uma tem a sua função.
 *
 * O filtro «Vencidas» e o cartão VENCIDO chamam ESTA função, os dois. É o que
 * garante que o cartão soma exactamente o que a lista mostra.
 */
export const faturaVencida = (f, hoje = hojeISO()) => {
  if (!f || faturaPaga(f)) return false;
  const prev = String(f.previsao_pagamento || "").slice(0, 10);
  return !!prev && prev < hoje;
};

export const faturaBloqueada = (f) => statusFatura(f) === "Pagamento bloqueado";

/* ─────────────────────────────────────────────────────────────────────────
 * F1 — NÃO SE PAGA O QUE NÃO TEM FATURA
 *
 * A regra da Juliana: «não é possível marcar como Pago sem fatura anexada».
 *
 * Mora aqui, e não em cada botão, porque há QUATRO sítios que põem uma fatura
 * em Pago — o botão de uma, o botão das selecionadas, o Fluxo Futuro e o
 * próprio seletor do formulário. Uma regra escrita quatro vezes é uma regra
 * com três buracos à espera: basta alguém acrescentar um quinto caminho, ou
 * corrigir três dos quatro.
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Esta fatura tem ficheiro?
 *
 * ATENÇÃO à listagem: o Contas a Pagar lê a vista `faturas_lista`, que NÃO
 * traz o `anexo_b64` (foi assim que se resolveu o ecrã em branco). Uma fatura
 * antiga, ainda não migrada, chega ali com `anexo_nome` preenchido e mais
 * nada. Se esta pergunta olhasse para os bytes, todas as faturas antigas
 * passariam por «sem anexo» e ninguém conseguia marcar nada como pago.
 *
 * Por isso a pergunta é feita pelo que a listagem traz: o nome ou o caminho.
 */
export const faturaTemAnexo = (f) =>
  !!(f && (String(f.anexo_caminho || "") || String(f.anexo_nome || "")));

/**
 * Pode esta fatura passar a Pago? Devolve o motivo quando não pode, para quem
 * chama o poder DIZER — um botão que não faz nada e não explica porquê é pior
 * que um botão que falha.
 *
 * A regra vale para a PASSAGEM, não para o estado: uma fatura que já está em
 * Pago sem anexo (há-as, de antes desta regra) fica como está. Aplicar isto ao
 * que já lá está não corrigia nada e punha meio Contas a Pagar em erro.
 */
export function podeMarcarPaga(f) {
  if (!f) return { pode: false, motivo: "Fatura inexistente." };
  if (faturaPaga(f)) return { pode: true };          // já está; não é passagem
  if (!faturaTemAnexo(f))
    return { pode: false, motivo: "Esta fatura não tem o documento anexado. Anexa-o antes de a marcares como paga." };
  return { pode: true };
}
