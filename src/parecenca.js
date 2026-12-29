/**
 * QUANTO É QUE DUAS COISAS SE PARECEM
 *
 * O ERP tem agora três sítios a fazer a mesma pergunta:
 *   · que fatura corresponde a este custo previsto?          (M6, mapas)
 *   · que lançamento do banco pagou esta fatura?             (F4)
 *   · esta previsão vencida já foi paga no extrato?          (X2)
 *
 * São a mesma conta — comparar um valor, uma data e um texto — feita sobre
 * objectos com nomes de campos diferentes. Escrita três vezes, cada cópia ia
 * ganhando os seus próprios limiares, e ao fim de uns meses a mesma dupla
 * aparecia no topo num ecrã e a meio da lista noutro, sem ninguém perceber
 * porquê.
 *
 * Por isso a conta mora aqui, uma vez, sobre uma forma neutra
 * `{ valor, data, texto }`, e cada ecrã traz um adaptador de três linhas.
 *
 * NOTA sobre o que isto não é: isto ORDENA candidatos, não decide nada. Quem
 * liga é sempre quem está a ver. Por isso devolve `motivos` em português — uma
 * percentagem sozinha não dá a ninguém maneira de discordar dela.
 */

const DIA = 86400000;

/** Palavras com mais de 3 letras, sem acentos — para comparar descrições. */
export const palavrasChave = (t) => new Set(
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/).filter(w => w.length > 3)
);

export const nDia = (iso) => {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return new Date(s + "T00:00:00").getTime();
};

/**
 * A conta, sobre a forma neutra.
 *
 * Valor 50%, data 25%, texto 25% — os pesos que já vinham do ERP da Rio.
 *
 * Os valores comparam-se em ABSOLUTO: uma saída do banco é −1.200 e a fatura é
 * 1.200. Sem isto, nenhuma fatura casava com nenhum pagamento, que é
 * precisamente o caso para que isto serve.
 */
export function parecenca(a, b, { janelaDias = 90 } = {}) {
  const va = Math.abs(parseFloat(a?.valor) || 0);
  const vb = Math.abs(parseFloat(b?.valor) || 0);
  const maior = Math.max(va, vb, 1);
  const difRel = Math.abs(va - vb) / maior;
  const sValor = Math.max(0, 1 - difRel * 4);          // zero se diferir mais de 25%

  const da = nDia(a?.data), db = nDia(b?.data);
  let dias = null, sData = 0.5;                        // sem data: nem ajuda nem prejudica
  if (da != null && db != null) {
    dias = Math.round(Math.abs(da - db) / DIA);
    sData = Math.max(0, 1 - dias / janelaDias);
  }

  const pa = palavrasChave(a?.texto);
  const pb = palavrasChave(b?.texto);
  let comuns = 0; pa.forEach(w => { if (pb.has(w)) comuns++; });
  const sTexto = pa.size ? Math.min(1, comuns / Math.min(pa.size, 3)) : 0;

  const motivos = [];
  if (difRel < 0.005) motivos.push("valor igual");
  else if (sValor > 0) motivos.push(`valor difere ${(difRel * 100).toFixed(1)}%`);
  if (dias === 0) motivos.push("mesma data");
  else if (dias != null && dias <= 31) motivos.push(`${dias} dia${dias === 1 ? "" : "s"} de diferença`);
  if (String(a?.data || "").slice(0, 7) === String(b?.data || "").slice(0, 7) && String(a?.data || "")) motivos.push("mesmo mês");
  if (comuns > 0) motivos.push(`${comuns} palavra${comuns === 1 ? "" : "s"} em comum`);

  // As parcelas saem no resultado, e não só a soma: quem chama precisa de
  // distinguir «valor certo mas data nenhuma» de «tudo meio certo», que dão
  // somas parecidas e significam coisas muito diferentes.
  return { score: sValor * 0.5 + sData * 0.25 + sTexto * 0.25,
           sValor, sData, sTexto, dias, difRel, motivos };
}

/* ─────────────────────────────────────────────────────────────────────────
 * OS ADAPTADORES — três linhas cada, e é tudo o que cada ecrã precisa
 * ───────────────────────────────────────────────────────────────────────── */

/** Um custo previsto (Fluxo Futuro, plano de obra). */
export const doPrevisto = (p) => ({
  valor: p?.valor, data: p?.data, texto: p?.descricao,
});

/** Uma fatura. A data que conta é a que se tenciona pagar, não a de emissão. */
export const daFatura = (f) => ({
  valor: f?.valor,
  data: f?.previsao_pagamento || f?.vencimento,
  texto: `${f?.fornecedor || ""} ${f?.fatura || ""}`,
});

/**
 * Um lançamento do banco.
 *
 * O descritivo do extrato é o campo `movimento` ("PAG EDP SERVICO UNIV"), e é
 * onde está o nome do fornecedor — é o que faz o casamento por texto valer
 * alguma coisa aqui. `detalhes` entra também: alguns bancos põem lá a
 * referência, e nada se perde em olhar para os dois.
 */
export const doMovimento = (m) => ({
  valor: m?.valor, data: m?.data,
  texto: `${m?.movimento || ""} ${m?.detalhes || ""}`,
});
