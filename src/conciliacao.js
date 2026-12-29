/**
 * CONCILIAÇÃO — que lançamento do banco pagou esta fatura (F4)
 *
 * E o inverso (X2): esta previsão vencida já foi paga e ninguém a fechou?
 *
 * A conta de parecença é a do `parecenca.js`, partilhada com os mapas. O que
 * vive aqui é o que é próprio da conciliação bancária: que movimentos sequer
 * podem ser candidatos, e quando é que uma sugestão é boa o suficiente para
 * se mostrar a alguém.
 */

import { parecenca, daFatura, doMovimento, doPrevisto } from './parecenca.js'

/** Abaixo disto a sugestão é ruído e faz mais mal que bem. */
export const LIMIAR = 0.45

/**
 * Uma correspondência tem de assentar em MAIS DO QUE O VALOR.
 *
 * Duas saídas de 1.200 € separadas por nove meses pontuam 0,48 só pelo valor
 * — acima do limiar, e quase de certeza coisas diferentes. Num extrato de um
 * ano há dezenas de saídas com o valor de qualquer fatura; o valor sozinho
 * não distingue nada. Exige-se que a data ou o texto digam alguma coisa.
 */
export const apoiadaEmMaisQueValor = (r) => r.sData > 0 || r.sTexto > 0

/**
 * Os movimentos que podem ter pago esta fatura.
 *
 * Três filtros antes de pontuar seja o que for:
 *
 *  1. SÓ SAÍDAS. Uma fatura a pagar é dinheiro que sai. Sem isto, uma entrada
 *     de 1.200 € aparecia no topo das sugestões para uma fatura de 1.200 € —
 *     valor igual, pontuação alta, e completamente errado.
 *  2. SÓ DA MESMA EMPRESA. Duas sociedades do grupo pagam a mesma avença ao
 *     mesmo contabilista, no mesmo dia, pelo mesmo valor. Sem este filtro, a
 *     fatura de uma seria conciliada contra a saída da outra e as duas contas
 *     ficavam erradas. Se a fatura não tiver empresa, não se filtra — mais
 *     vale sugerir de mais que não sugerir nada.
 *  3. SÓ OS QUE ESTÃO LIVRES. Um movimento que já paga outra fatura não pode
 *     aparecer: a base recusa-o (índice único) e oferecer o que vai dar erro é
 *     pior que não oferecer.
 */
export function sugerirMovimentos(fatura, movimentos, { jaLigados = new Set(), limiar = LIMIAR, max = 6 } = {}) {
  if (!fatura) return []
  const emp = String(fatura.empresa || '')
  const alvo = daFatura(fatura)

  return (movimentos || [])
    .filter(m => {
      if (!m || jaLigados.has(m.id)) return false
      if (m.id === fatura.movimento_id) return false          // já é este
      if ((parseFloat(m.valor) || 0) >= 0) return false       // só saídas
      if (emp && m.empresa_id && String(m.empresa_id) !== emp) return false
      return true
    })
    .map(m => ({ movimento: m, ...parecenca(alvo, doMovimento(m)) }))
    .filter(s => s.score >= limiar && apoiadaEmMaisQueValor(s))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
}

/**
 * X2 — previsões vencidas que já parecem pagas no banco.
 *
 * Mesma ideia ao contrário: para cada previsão em aberto cuja data já passou,
 * procura-se a saída do banco que lhe corresponde. A Juliana contou ~15
 * destas; são previsões que continuam a pesar no Fluxo Futuro depois de o
 * dinheiro já ter saído, portanto o saldo projetado está errado para baixo.
 *
 * Devolve só as que têm candidato — uma lista de «talvez» sobre tudo não
 * serviria a ninguém.
 */
export function previsoesJaPagas(previsoes, movimentos, { hoje, jaLigados = new Set(), limiar = LIMIAR } = {}) {
  const hj = String(hoje || new Date().toISOString().slice(0, 10)).slice(0, 10)
  const saidas = (movimentos || []).filter(m => m && (parseFloat(m.valor) || 0) < 0 && !jaLigados.has(m.id))

  const out = []
  for (const p of previsoes || []) {
    if (!p || String(p.data || '').slice(0, 10) >= hj) continue     // ainda não venceu
    const alvo = doPrevisto(p)
    const emp = String(p.empresa || '')
    let melhor = null
    for (const m of saidas) {
      if (emp && m.empresa_id && String(m.empresa_id) !== emp) continue
      const r = parecenca(alvo, doMovimento(m))
      if (r.score >= limiar && apoiadaEmMaisQueValor(r) && (!melhor || r.score > melhor.score)) melhor = { movimento: m, ...r }
    }
    if (melhor) out.push({ previsao: p, ...melhor })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Os movimentos que já estão presos a uma fatura — para não os voltar a oferecer. */
export const movimentosJaLigados = (faturas) =>
  new Set((faturas || []).map(f => f?.movimento_id).filter(Boolean))

/**
 * Em palavras, para quem vê.
 *
 * Não se decide pela soma. Um par perfeito — valor ao cêntimo, pagamento no
 * próprio dia, nome do fornecedor no descritivo — chega no máximo a 0,88,
 * porque `palavrasChave` deita fora as palavras de três letras e metade dos
 * fornecedores chama-se EDP, NOS ou BPI. Um limiar de 0,9 sobre a soma nunca
 * diria «muito provável» a ninguém.
 *
 * O que uma pessoa usa para ter a certeza é outra coisa: o valor bate ao
 * cêntimo e a data é a mesma ou de um ou dois dias. É isso que se pergunta.
 */
export const forca = (r) => {
  const o = typeof r === 'number' ? { score: r, sValor: 0, dias: null } : (r || {})
  if (o.sValor >= 0.999 && o.dias != null && o.dias <= 2) return 'muito provável'
  if (o.score >= 0.7) return 'provável'
  return 'possível'
}
