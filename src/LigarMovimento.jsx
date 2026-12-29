/**
 * F4 — ao marcar uma fatura como paga, dizer QUAL saída do banco a pagou.
 *
 * Isto substitui as duas caixas de confirmação que havia antes. Perguntar
 * "confirmas?" duas vezes de seguida é uma pergunta a que toda a gente
 * responde que sim sem ler; mostrar a fatura ao lado do lançamento do banco e
 * pedir para escolher é a mesma travagem a fazer trabalho útil.
 *
 * Deixa passar sem escolher nenhum — de propósito. O extrato do mês pode
 * ainda não ter sido importado, e obrigar a conciliar nessa altura impedia
 * alguém de registar um pagamento que aconteceu mesmo. Nesse caso a fatura
 * fica em "Pago" por conciliar, e aparece na lista de quem anda a fechar o mês.
 */

import { useMemo, useState } from 'react'
import { sugerirMovimentos, forca } from './conciliacao.js'
import { fmtEUR, fmtData } from './formato.js'

const C = { navy: '#091C2A', ouro: '#BAA685', vermelho: '#A93226', verde: '#1F7A54', cinza: '#7E8388' }

const CORES = {
  'muito provável': { fundo: '#EAF4EE', texto: '#1B6A49', borda: '#C9E3D5' },
  'provável':       { fundo: '#FDF4E8', texto: '#8A6220', borda: '#EFD9B5' },
  'possível':       { fundo: '#F3F0EB', texto: '#7E8388', borda: '#E7DED2' },
}

export default function LigarMovimento({ fatura, movimentos, jaLigados, aberto, onFechar, onConfirmar }) {
  const [escolhido, setEscolhido] = useState(null)
  const [pesq, setPesq] = useState('')
  const [aGravar, setAGravar] = useState(false)

  const sugestoes = useMemo(
    () => (aberto && fatura ? sugerirMovimentos(fatura, movimentos, { jaLigados }) : []),
    [aberto, fatura, movimentos, jaLigados])

  // A pesquisa serve para o caso em que a sugestão falhou — e vai falhar
  // sempre que o descritivo do banco não se pareça nada com o fornecedor.
  // Sem ela, quem não visse a sua saída na lista não tinha saída nenhuma.
  const encontrados = useMemo(() => {
    const t = pesq.trim().toLowerCase()
    if (!t || !aberto) return []
    const emp = String(fatura?.empresa || '')
    return (movimentos || [])
      .filter(m => m && (parseFloat(m.valor) || 0) < 0 && !jaLigados?.has(m.id)
        && (!emp || !m.empresa_id || String(m.empresa_id) === emp)
        && (`${m.movimento || ''} ${m.detalhes || ''} ${m.valor}`.toLowerCase().includes(t)))
      .slice(0, 12)
      .map(m => ({ movimento: m, score: 0, motivos: [], sValor: 0, dias: null }))
  }, [pesq, movimentos, jaLigados, fatura, aberto])

  if (!aberto || !fatura) return null

  const lista = pesq.trim() ? encontrados : sugestoes

  async function confirmar(comMovimento) {
    setAGravar(true)
    await onConfirmar?.(comMovimento ? escolhido?.movimento?.id || null : null)
    setAGravar(false)
    setEscolhido(null); setPesq('')
  }

  const Linha = ({ s }) => {
    const m = s.movimento
    const sel = escolhido?.movimento?.id === m.id
    const f = s.score ? forca(s) : null
    const cor = f ? CORES[f] : CORES['possível']
    return (
      <button onClick={() => setEscolhido(sel ? null : s)}
        style={{ textAlign: 'left', width: '100%', background: sel ? '#F2F7FA' : '#fff',
                 border: `1px solid ${sel ? '#9FC3DA' : '#EFE8DE'}`, borderRadius: 9, padding: '10px 12px',
                 cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 14, color: sel ? '#2C4A63' : '#D8CCBB' }}>{sel ? '◉' : '○'}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 12, color: C.navy, fontWeight: 600,
                         overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {m.movimento || '—'}
          </span>
          <span style={{ display: 'block', fontSize: 10.5, color: C.cinza, fontFamily: 'var(--fonte-numero)', marginTop: 2 }}>
            {fmtData(m.data)} · {m.banco || m.conta_id}
            {s.motivos?.length ? ` · ${s.motivos.join(', ')}` : ''}
          </span>
        </span>
        {f && (
          <span style={{ background: cor.fundo, color: cor.texto, border: `1px solid ${cor.borda}`,
                         fontSize: 9.5, padding: '2px 7px', borderRadius: 999, whiteSpace: 'nowrap',
                         fontFamily: 'var(--fonte-numero)', textTransform: 'uppercase' }}>{f}</span>
        )}
        <span style={{ fontFamily: 'var(--fonte-numero)', fontWeight: 700, fontSize: 12.5,
                       color: C.vermelho, whiteSpace: 'nowrap' }}>{fmtEUR(m.valor)}</span>
      </button>
    )
  }

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onFechar?.() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 400,
               display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: '#fff', borderRadius: 14, width: 'min(680px, 100%)', maxHeight: '88vh',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

        <div style={{ padding: '16px 20px', borderBottom: '1px solid #EFE8DE', background: '#FBF7F1' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.navy, fontFamily: 'var(--fonte-titulo)' }}>
            Marcar como paga — qual o lançamento do banco?
          </div>
          <div style={{ fontSize: 12, color: C.cinza, marginTop: 5, fontFamily: 'var(--fonte-numero)' }}>
            {fatura.fornecedor || '—'} · {fatura.fatura || fatura.id} · <strong style={{ color: C.navy }}>{fmtEUR(fatura.valor)}</strong>
            {fatura.previsao_pagamento ? ` · previsto para ${fmtData(fatura.previsao_pagamento)}` : ''}
          </div>
        </div>

        <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
          <input value={pesq} onChange={e => setPesq(e.target.value)}
            placeholder="Procurar no extrato (descritivo ou valor)…"
            style={{ background: '#F9F5EF', border: '1px solid #E3D9CC', borderRadius: 8,
                     padding: '9px 12px', fontSize: 12.5, outline: 'none' }} />

          {!pesq.trim() && (
            <div style={{ fontSize: 10.5, color: C.cinza, textTransform: 'uppercase', fontFamily: 'var(--fonte-numero)' }}>
              {sugestoes.length ? 'Saídas que parecem corresponder' : 'Sem correspondência no extrato'}
            </div>
          )}

          {lista.length === 0 && (
            <div style={{ padding: '18px 4px', fontSize: 12, color: C.cinza, lineHeight: 1.6 }}>
              {pesq.trim()
                ? 'Nenhuma saída encontrada com esse texto.'
                : 'Não encontrei nenhuma saída parecida — o extrato deste mês pode ainda não estar importado, ou o descritivo do banco não se parece com o fornecedor. Procura acima, ou marca como paga sem indicar o lançamento e liga-o depois.'}
            </div>
          )}

          {lista.map(s => <Linha key={s.movimento.id} s={s} />)}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid #EFE8DE', display: 'flex',
                      justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#FBFAF8' }}>
          <button onClick={() => onFechar?.()} disabled={aGravar}
            style={{ background: 'none', border: 'none', color: C.cinza, fontSize: 12.5, cursor: 'pointer' }}>
            Cancelar
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => confirmar(false)} disabled={aGravar}
              title="A fatura fica paga, mas por conciliar com o extrato"
              style={{ background: '#F0EAE2', color: '#5C6166', border: 'none', padding: '9px 16px',
                       borderRadius: 8, fontSize: 12.5, cursor: aGravar ? 'wait' : 'pointer' }}>
              Pagar sem indicar
            </button>
            <button onClick={() => confirmar(true)} disabled={aGravar || !escolhido}
              style={{ background: escolhido ? C.verde : '#E7DED2', color: escolhido ? '#fff' : '#9DA2A6',
                       border: 'none', padding: '9px 20px', borderRadius: 8, fontSize: 12.5, fontWeight: 600,
                       cursor: aGravar ? 'wait' : escolhido ? 'pointer' : 'default' }}>
              {aGravar ? 'A gravar…' : 'Pagar e conciliar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
