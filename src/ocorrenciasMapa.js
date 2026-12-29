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

import { parecenca, palavrasChave as _pc, doPrevisto, daFatura, nDia } from "./parecenca.js";

const DIA = 86400000;

export const palavrasChave = _pc;


/**
 * Quanto é que esta fatura se parece com este custo previsto.
 *
 * A conta mudou de sítio, não de resultado: vive agora no `parecenca.js`,
 * partilhada com a conciliação bancária (F4) e com as previsões já pagas
 * (X2). Aqui fica só o adaptador. Antes eram três cópias a caminho de ganhar
 * limiares diferentes cada uma.
 */
export function pontuar(previsto, fat) {
  return parecenca(doPrevisto(previsto), daFatura(fat));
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
