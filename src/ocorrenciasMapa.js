// ─────────────────────────────────────────────────────────────────────────────
// OCORRÊNCIAS QUE PODEM ENTRAR NUM MAPA DE PAGAMENTO
//
// Uma despesa recorrente não é um pagamento: é uma regra que gera um pagamento
// por mês. A avença de contabilidade de janeiro e a de fevereiro são duas
// linhas distintas de um mapa, e cada uma segue o seu caminho — uma pode ser
// paga e a outra ficar para trás.
//
// Daí a ideia de OCORRÊNCIA: a regra mais a data, com uma chave própria
// (`rec_123@2027-01-05`). É essa chave que vai para `origem_id` no item do
// mapa, e é por ela que se sabe se aquela ocorrência já foi consumida.
//
// Trazido do ERP da Rio Capital (src/conciliacao.js), adaptado à LPX: lá a
// tabela chama-se `recorrentes`, aqui `despesas_recorrentes`, e a expansão das
// ocorrências é a do nosso recorrentes.js, que já cá estava.
// ─────────────────────────────────────────────────────────────────────────────

const DIA = 86400000;

/** Palavras com mais de 3 letras, sem acentos — para comparar descrições. */
export const palavrasChave = (t) => new Set(
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/).filter(w => w.length > 3)
);

const nDia = (iso) => {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return new Date(s + "T00:00:00").getTime();
};

/**
 * Quanto é que esta fatura se parece com este custo previsto.
 *
 * Serve para ORDENAR a lista de faturas candidatas, nunca para decidir
 * sozinho: quem liga é sempre quem está a ver. Pesa o valor a 50%, a data a
 * 25% e as palavras em comum a 25%, e devolve também os motivos em português
 * para a pessoa perceber porque é que aquela está no topo.
 *
 * Trazido do conciliacao.js do ERP da Rio Capital.
 */
export function pontuar(previsto, fat) {
  const vp = Math.abs(parseFloat(previsto.valor) || 0);
  const vf = Math.abs(parseFloat(fat.valor) || 0);
  const maior = Math.max(vp, vf, 1);
  const difRel = Math.abs(vp - vf) / maior;
  const sValor = Math.max(0, 1 - difRel * 4);          // zero se diferir mais de 25%

  const dataFat = fat.previsao_pagamento || fat.vencimento;
  const a = nDia(previsto.data), b = nDia(dataFat);
  let dias = null, sData = 0.5;
  if (a != null && b != null) {
    dias = Math.round(Math.abs(a - b) / DIA);
    sData = Math.max(0, 1 - dias / 90);                // zero a partir de 3 meses
  }

  const pa = palavrasChave(previsto.descricao);
  const pb = palavrasChave(`${fat.fornecedor || ""} ${fat.fatura || ""}`);
  let comuns = 0; pa.forEach(w => { if (pb.has(w)) comuns++; });
  const sTexto = pa.size ? Math.min(1, comuns / Math.min(pa.size, 3)) : 0;

  const motivos = [];
  if (difRel < 0.005) motivos.push("valor igual");
  else if (sValor > 0) motivos.push(`valor difere ${(difRel * 100).toFixed(1)}%`);
  if (dias === 0) motivos.push("mesma data");
  else if (dias != null && dias <= 31) motivos.push(`${dias} dia${dias === 1 ? "" : "s"} de diferença`);
  if (String(previsto.data).slice(0, 7) === String(dataFat || "").slice(0, 7)) motivos.push("mesmo mês");
  if (comuns > 0) motivos.push(`${comuns} palavra${comuns === 1 ? "" : "s"} em comum`);

  return { score: sValor * 0.5 + sData * 0.25 + sTexto * 0.25, dias, difRel, motivos };
}

/** A chave de uma baixa: identifica UMA ocorrência, não a regra. */
export const chaveOcorrencia = (origem, origemId, data) =>
  `${origem}|${origemId}|${String(data).slice(0, 10)}`;

/** Desfaz o `origem_id` de um item de mapa que veio de uma recorrente. */
export const partirOcorrenciaId = (id) => {
  const s = String(id || "");
  const i = s.lastIndexOf("@");
  return i < 0 ? { regraId: s, data: null } : { regraId: s.slice(0, i), data: s.slice(i + 1) };
};

/**
 * As ocorrências de despesas recorrentes que ainda podem entrar num mapa.
 *
 * Exclui três coisas, e cada uma por um motivo diferente:
 *   · regras inativas e as de entrada — um mapa de pagamentos são saídas;
 *   · ocorrências já baixadas — foram consumidas por um mapa anterior;
 *   · tudo fora da janela — do princípio do mês corrente (uma avença do dia 5
 *     ainda se paga no dia 20) até 60 dias à frente, que é o horizonte de um
 *     mapa.
 *
 * `ocorrenciasDe` vem do recorrentes.js e é passada de fora para esta função
 * ficar pura e testável sem montar o ecrã.
 */
export function ocorrenciasParaMapa({
  recorrentes = [], baixas = [], ocorrenciasDe, de, ate, hoje = new Date(),
} = {}) {
  if (typeof ocorrenciasDe !== "function") return [];
  const dois = (n) => String(n).padStart(2, "0");
  const inicio = de || `${hoje.getFullYear()}-${dois(hoje.getMonth() + 1)}-01`;
  const fim = ate || new Date(hoje.getTime() + 60 * DIA).toISOString().slice(0, 10);

  const jaBaixadas = new Set(
    (baixas || []).map(b => chaveOcorrencia(b.origem, b.origem_id, b.data_ocorrencia))
  );

  const out = [];
  (recorrentes || []).forEach(r => {
    if (r.ativa === false) return;
    if (r.tipo === "entrada") return;
    let ocs = [];
    // Uma regra malformada não pode deitar abaixo a lista toda.
    try { ocs = ocorrenciasDe(r, { de: inicio, ate: fim }) || []; } catch { ocs = []; }
    ocs.forEach(oc => {
      const data = String(oc.data).slice(0, 10);
      if (jaBaixadas.has(chaveOcorrencia("recorrente", r.id, data))) return;
      out.push({
        regraId: r.id,
        ocorrenciaId: `${r.id}@${data}`,
        data,
        valor: oc.valor,
        descricao: oc.descricao,
        empresa: r.empresa || "",
        categoria: r.categoria || "",
        subcategoria: r.subcategoria || "",
      });
    });
  });

  return out.sort((a, b) =>
    a.data.localeCompare(b.data) || String(a.descricao).localeCompare(String(b.descricao)));
}
