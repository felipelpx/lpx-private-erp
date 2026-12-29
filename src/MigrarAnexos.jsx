/**
 * MIGRAR ANEXOS — tirar os PDFs de dentro da base, aos poucos
 *
 * Porque é um botão e não um script: um script precisaria da chave de serviço
 * do Supabase, que nunca deve sair do painel nem passar por uma conversa. Aqui
 * corre com a tua sessão, com as tuas permissões, e vês o que está a acontecer.
 *
 * Pode ser interrompido a meio — fechar o separador, ir-se a net abaixo — e
 * retomado depois sem estragar nada: `migrarAnexo` grava o caminho ANTES de
 * largar o base64, e salta as faturas que já tenham caminho.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from './supabase.js'
import { migrarAnexo } from './anexos.js'
import { fmtTamanho } from './formato.js'

const C = { navy: '#091C2A', ouro: '#BAA685', creme: '#FCF3EB', vermelho: '#A93226', verde: '#1F7A54', cinza: '#7E8388' }

// Quantas faturas se trazem de cada vez. Com anexos de alguns MB, trazer
// muitas de uma vez é voltar a pedir à base exactamente o que fez o Contas a
// Pagar passar do tempo. Cinco é pouco, e é de propósito.
const LOTE = 5

export default function MigrarAnexos() {
  const [porFazer, setPorFazer] = useState(null)   // null = ainda não contou
  const [bytes, setBytes] = useState(0)
  const [aCorrer, setACorrer] = useState(false)
  const [feitas, setFeitas] = useState(0)
  const [libertado, setLibertado] = useState(0)
  const [falhas, setFalhas] = useState([])
  const [erro, setErro] = useState('')
  // `parar` tem de ser uma referência, não estado: o ciclo lá em baixo corre
  // dentro de um fecho que foi criado quando o botão «Migrar» foi carregado, e
  // nunca chegaria a ver um `useState` actualizado depois disso. Com estado, o
  // botão «Parar» mudava de cor e a migração continuava alegremente até ao fim.
  const parar = useRef(false)

  /** Quantas faltam. Conta sem trazer os anexos — só o tamanho. */
  const contar = useCallback(async () => {
    setErro('')
    const { count, error } = await supabase
      .from('faturas').select('id', { count: 'exact', head: true })
      .is('anexo_caminho', null).neq('anexo_b64', '')
    if (error) {
      // A coluna ainda não existe → a migração de base de dados não foi corrida.
      setErro(/anexo_caminho/.test(error.message)
        ? 'A coluna anexo_caminho ainda não existe. Corre primeiro o supabase/anexos-storage.sql.'
        : error.message)
      setPorFazer(null)
      return
    }
    setPorFazer(count || 0)
  }, [])

  useEffect(() => { contar() }, [contar])

  async function correr() {
    setACorrer(true); parar.current = false; setFalhas([]); setFeitas(0); setLibertado(0); setErro('')
    let seguir = true
    let paradas = 0   // quantas já vimos e não conseguimos migrar

    while (seguir && !parar.current) {
      // Traz só um punhado, e SALTA as que já falharam, senão a mesma fatura
      // partida fazia isto andar à roda para sempre.
      const { data, error } = await supabase
        .from('faturas').select('id, anexo_nome, anexo_b64, anexo_caminho')
        .is('anexo_caminho', null).neq('anexo_b64', '')
        .order('id').range(paradas, paradas + LOTE - 1)

      if (error) { setErro(error.message); break }
      if (!data || data.length === 0) { seguir = false; break }

      for (const linha of data) {
        if (parar.current) { seguir = false; break }
        const r = await migrarAnexo(supabase, linha, { tabela: 'faturas' })
        if (r.ok && !r.saltou) {
          setFeitas(n => n + 1)
          setLibertado(b => b + (r.bytes || 0))
          setPorFazer(n => (n === null ? null : Math.max(0, n - 1)))
        } else if (!r.ok) {
          paradas++
          setFalhas(f => [...f, { id: linha.id, nome: linha.anexo_nome, erro: r.erro }])
        }
      }
    }
    setACorrer(false)
    contar()
  }

  const caixa = { background: '#fff', border: '1px solid #E7DED2', borderRadius: 12, padding: 18 }
  const botao = (cor, on) => ({
    background: on ? cor : '#E7DED2', color: on ? '#fff' : '#9DA2A6', border: 'none',
    padding: '9px 18px', borderRadius: 8, fontSize: 13, fontWeight: 600,
    cursor: on ? 'pointer' : 'default',
  })

  return (
    <div style={{ ...caixa, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.navy, fontFamily: 'var(--fonte-titulo)' }}>
          Anexos guardados dentro da base
        </div>
        <div style={{ fontSize: 12, color: C.cinza, marginTop: 4, lineHeight: 1.5 }}>
          Os PDFs antigos estão dentro das linhas das faturas. Isto passa-os para o
          armazenamento de ficheiros, uma fatura de cada vez. Podes parar e continuar
          depois — nenhuma fatura fica sem anexo pelo caminho.
        </div>
      </div>

      {erro && (
        <div style={{ background: '#FDF0EE', border: `1px solid ${C.vermelho}33`, borderRadius: 8, padding: '10px 12px', fontSize: 12, color: C.vermelho }}>
          {erro}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 10, color: C.cinza, textTransform: 'uppercase', fontFamily: 'var(--fonte-numero)' }}>Por migrar</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: C.navy, fontFamily: 'var(--fonte-numero)' }}>
            {porFazer === null ? '—' : porFazer}
          </div>
        </div>
        {feitas > 0 && (
          <div>
            <div style={{ fontSize: 10, color: C.cinza, textTransform: 'uppercase', fontFamily: 'var(--fonte-numero)' }}>Migradas agora</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: C.verde, fontFamily: 'var(--fonte-numero)' }}>
              {feitas} <span style={{ fontSize: 12, fontWeight: 400, color: C.cinza }}>· {fmtTamanho(libertado)}</span>
            </div>
          </div>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {!aCorrer
            ? <button onClick={correr} disabled={!porFazer} style={botao(C.navy, !!porFazer)}>
                {porFazer ? `Migrar ${porFazer}` : 'Nada por migrar'}
              </button>
            : <button onClick={() => { parar.current = true }} style={botao(C.vermelho, true)}>Parar</button>}
        </div>
      </div>

      {aCorrer && (
        <div style={{ fontSize: 12, color: C.cinza }}>
          A migrar… {feitas} feita{feitas === 1 ? '' : 's'}. Podes fechar isto — o que já passou está passado.
        </div>
      )}

      {falhas.length > 0 && (
        <div style={{ borderTop: '1px solid #F0E8DC', paddingTop: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: C.vermelho, marginBottom: 6 }}>
            {falhas.length} ficaram por migrar (continuam a funcionar como estão):
          </div>
          <div style={{ maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {falhas.map((f, i) => (
              <div key={i} style={{ fontSize: 11, color: C.cinza, fontFamily: 'var(--fonte-numero)' }}>
                {f.id} · {f.nome || '—'} — {f.erro}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
