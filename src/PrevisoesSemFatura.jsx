/**
 * F3 — as previsões que ainda não têm fatura, à vista e filtráveis.
 *
 * Uma previsão é uma intenção: «em março vamos pagar 4.300 € de empreitada».
 * Vira custo real quando aparece a fatura. Enquanto não aparece, continua a
 * pesar no Fluxo Futuro — e é isso que se quer, até ao dia em que deixa de
 * ser verdade.
 *
 * Duas coisas correm mal e ficam escondidas:
 *
 *   · a previsão VENCEU e ninguém lhe pôs fatura. Ou o pagamento não
 *     aconteceu, ou aconteceu e não foi registado. As duas hipóteses pedem
 *     uma acção, e nenhuma delas se vê num total.
 *   · a previsão venceu, o dinheiro JÁ SAIU do banco, e ela continua aberta.
 *     O saldo projetado está errado para menos. A Juliana contou cerca de 15
 *     destas (o X2 da lista dela). São as que aqui aparecem com «já parece
 *     paga» — a saída do extrato encontrada ao lado.
 *
 * Isto NÃO fecha nada sozinho. Mostra, ordena e aponta; quem decide é quem lê.
 */

import { useMemo, useState } from 'react'
import { previsoesJaPagas, forca } from './conciliacao.js'
import { fmtEUR, fmtData } from './formato.js'

const C = { navy: '#091C2A', cinza: '#7E8388', vermelho: '#A93226', ambar: '#A8762F', verde: '#1F7A54' }

const FILTROS = [
  { id: 'vencidas', rot: 'Vencidas' },
  { id: 'pagas',    rot: 'Já parecem pagas' },
  { id: 'todas',    rot: 'Todas' },
]

/**
 * @param previsoes  despesas previstas em aberto, já filtradas pelos projetos escolhidos
 * @param movimentos saídas do banco do mesmo período (para o X2); pode vir vazio
 * @param hoje       data de referência, injectável para o teste não depender do dia
 */
export default function PrevisoesSemFatura({
  previsoes = [], movimentos = [], hoje, nomeEmpresa, onConverter, onFechar, aberto,
}) {
  const [filtro, setFiltro] = useState('vencidas')
  const [pesq, setPesq] = useState('')

  const hj = String(hoje || new Date().toISOString().slice(0, 10)).slice(0, 10)

  // As que já parecem pagas, indexadas pela previsão para a lista as consultar
  // sem repetir a conta por linha.
  const jaPagas = useMemo(() => {
    const m = new Map()
    if (!aberto) return m
    for (const s of previsoesJaPagas(previsoes, movimentos, { hoje: hj })) m.set(s.previsao.id, s)
    return m
  }, [aberto, previsoes, movimentos, hj])

  const vencida = (p) => String(p?.data || '').slice(0, 10) < hj

  const lista = useMemo(() => {
    const t = pesq.trim().toLowerCase()
    return previsoes
      .filter(p => {
        if (filtro === 'vencidas' && !vencida(p)) return false
        if (filtro === 'pagas' && !jaPagas.has(p.id)) return false
        if (t && !`${p.descricao || ''} ${nomeEmpresa?.(p.empresa) || ''}`.toLowerCase().includes(t)) return false
        return true
      })
      // Primeiro as que já parecem pagas (são as que dão trabalho a mais no
      // fluxo), depois as mais antigas: uma previsão vencida há seis meses é
      // mais urgente que uma de ontem.
      .sort((a, b) => (jaPagas.has(b.id) - jaPagas.has(a.id))
        || String(a.data || '').localeCompare(String(b.data || '')))
  }, [previsoes, filtro, pesq, jaPagas, hj, nomeEmpresa])

  const contagens = useMemo(() => ({
    vencidas: previsoes.filter(vencida).length,
    pagas: jaPagas.size,
    todas: previsoes.length,
  }), [previsoes, jaPagas, hj])

  if (!aberto) return null

  const total = lista.reduce((s, p) => s + (parseFloat(p.valor) || 0), 0)

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onFechar?.() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 216,
               display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: '#fff', borderRadius: 16, width: 'min(900px, 96vw)', maxHeight: '88vh',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>

        <div style={{ padding: '20px 24px 14px' }}>
          <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'var(--fonte-titulo)', color: C.navy }}>
            Previsões sem fatura
          </div>
          <div style={{ fontSize: 12, color: C.cinza, marginTop: 5, lineHeight: 1.5 }}>
            Despesas previstas que ainda não têm documento. As que já venceram ou aconteceram
            e não foram registadas, ou estão à espera da fatura.
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap', alignItems: 'center' }}>
            {FILTROS.map(f => {
              const on = filtro === f.id
              return (
                <button key={f.id} onClick={() => setFiltro(f.id)}
                  style={{ background: on ? C.navy : '#F3EEE6', color: on ? '#fff' : '#5C6166',
                           border: 'none', padding: '6px 13px', borderRadius: 20, fontSize: 11.5,
                           cursor: 'pointer', fontWeight: on ? 700 : 400 }}>
                  {f.rot} ({contagens[f.id]})
                </button>
              )
            })}
            <input value={pesq} onChange={e => setPesq(e.target.value)} placeholder="Procurar…"
              style={{ marginLeft: 'auto', background: '#F9F5EF', border: '1px solid #E3D9CC',
                       borderRadius: 8, padding: '7px 11px', fontSize: 12, outline: 'none', minWidth: 180 }} />
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', borderTop: '1px solid #EFE8DE' }}>
          {lista.length === 0 ? (
            <div style={{ padding: 44, textAlign: 'center', fontSize: 13, color: '#9DA2A6' }}>
              {filtro === 'pagas'
                ? 'Nenhuma previsão vencida corresponde a uma saída do banco.'
                : filtro === 'vencidas'
                  ? 'Nenhuma previsão vencida sem fatura. Está tudo em dia.'
                  : 'Não há previsões em aberto.'}
            </div>
          ) : lista.map(p => {
            const pago = jaPagas.get(p.id)
            const venc = vencida(p)
            return (
              <div key={p.id} style={{ display: 'flex', gap: 14, alignItems: 'center',
                                       padding: '11px 24px', borderBottom: '1px solid #F7F2EA',
                                       background: pago ? '#FBF8F2' : '#fff' }}>
                <div style={{ flex: '1 1 42%', minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: C.navy, overflow: 'hidden',
                                textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.descricao || '—'}</div>
                  <div style={{ fontSize: 10.5, color: C.cinza, fontFamily: 'var(--fonte-numero)', marginTop: 2 }}>
                    {fmtData(p.data)} · {nomeEmpresa?.(p.empresa) || p.empresa || '—'}
                    {venc && <span style={{ color: C.vermelho, fontWeight: 700 }}> · vencida</span>}
                  </div>
                </div>

                <div style={{ fontFamily: 'var(--fonte-numero)', fontWeight: 700, fontSize: 12.5,
                              color: C.navy, whiteSpace: 'nowrap' }}>{fmtEUR(p.valor)}</div>

                <div style={{ flex: '1 1 38%', minWidth: 0 }}>
                  {pago ? (
                    <div title={pago.motivos.join(', ')}
                      style={{ background: '#FDF4E8', border: '1px solid #EFD9B5', borderRadius: 8, padding: '6px 10px' }}>
                      <div style={{ fontSize: 10, color: '#8A6220', fontWeight: 700, textTransform: 'uppercase',
                                    fontFamily: 'var(--fonte-numero)' }}>
                        já parece paga · {forca(pago)}
                      </div>
                      <div style={{ fontSize: 10.5, color: C.cinza, marginTop: 2, overflow: 'hidden',
                                    textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {fmtData(pago.movimento.data)} · {pago.movimento.movimento} · {fmtEUR(pago.movimento.valor)}
                      </div>
                    </div>
                  ) : (
                    <span style={{ fontSize: 11, color: '#C4C7CA' }}>sem correspondência no extrato</span>
                  )}
                </div>

                <button onClick={() => onConverter?.(p)}
                  title="Registar a fatura desta previsão — ela sai do fluxo e fica só o custo real"
                  style={{ background: '#EDF1F5', border: 'none', color: '#2C4A63', padding: '6px 12px',
                           borderRadius: 7, fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: 600 }}>
                  → fatura
                </button>
              </div>
            )
          })}
        </div>

        <div style={{ padding: '12px 24px', borderTop: '1px solid #EFE8DE', background: '#FBFAF8',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 12, color: C.cinza, fontFamily: 'var(--fonte-numero)' }}>
            {lista.length} previsão{lista.length === 1 ? '' : 'ões'} · {fmtEUR(total)}
          </div>
          <button onClick={() => onFechar?.()}
            style={{ background: '#E7DED2', border: 'none', color: '#5C6166', padding: '9px 18px',
                     borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>Fechar</button>
        </div>
      </div>
    </div>
  )
}
