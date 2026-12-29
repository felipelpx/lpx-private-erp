/**
 * O ANEXO DE UMA LINHA QUE JÁ EXISTE
 *
 * Metade do F1 («anexar/substituir depois numa linha existente») e todo o F2
 * («upload da fatura/recibo emitido em Contas a Receber»).
 *
 * Serve as duas tabelas — `faturas` e `recebiveis` — porque é o mesmo gesto e
 * as mesmas três coisas a gravar. Dois componentes quase iguais eram duas
 * regras a divergir: bastava corrigir num e esquecer o outro.
 *
 * Até agora o anexo só entrava no formulário «Nova Fatura». Quem tivesse
 * lançado uma fatura à pressa, sem o PDF à mão, tinha de abrir o formulário
 * inteiro outra vez para lhe pôr o ficheiro — e o formulário regrava tudo, o
 * que é muito mexer para acrescentar um ficheiro. Aqui é um botão na linha.
 *
 * Dois estados, um botão:
 *   · com anexo  → 📎  abre o ficheiro (e permite substituí-lo)
 *   · sem anexo  → 📎+ pede o ficheiro
 */

import { useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { guardarAnexo } from './anexos.js'
import { faturaTemAnexo } from './status.js'

export default function AnexoLinha({ registo, tabela = 'faturas', podeEditar, onVer, onGuardado }) {
  const input = useRef(null)
  const [aEnviar, setAEnviar] = useState(false)
  const tem = faturaTemAnexo(registo)

  async function escolhido(e) {
    const ficheiro = e.target.files?.[0]
    // Limpa-se o input já: sem isto, escolher DUAS VEZES o mesmo ficheiro não
    // dispara o evento a segunda vez (o valor não mudou), e quem tentasse
    // repetir um envio falhado via o botão não fazer rigorosamente nada.
    e.target.value = ''
    if (!ficheiro) return

    setAEnviar(true)
    const env = await guardarAnexo({ cliente: supabase, tabela, id: registo.id, ficheiro })
    if (!env.ok) { setAEnviar(false); alert('Não foi possível guardar o anexo:\n\n' + env.erro); return }

    const res = await onGuardado?.(registo.id, {
      anexo_nome: env.anexo_nome, anexo_caminho: env.anexo_caminho, anexo_b64: '',
    })
    setAEnviar(false)

    // O ficheiro foi enviado mas a linha não aceitou a alteração: a fatura
    // continua a parecer sem anexo. Dizê-lo, em vez de deixar o botão voltar
    // ao estado anterior como se nada tivesse acontecido.
    if (res?.error) { alert('O ficheiro foi guardado, mas a fatura não ficou atualizada:\n\n' + (res.error.message || res.error)); return }
    if (res && (!res.data || res.data.length === 0))
      alert('O ficheiro foi guardado, mas a fatura não ficou atualizada (provavelmente permissões).')
  }

  const base = {
    border: 'none', padding: '4px 9px', borderRadius: 6, fontSize: 11,
    cursor: aEnviar ? 'wait' : 'pointer',
  }

  if (aEnviar) return <span style={{ ...base, background: '#F3EEE6', color: '#7E8388' }}>⏳</span>

  return (
    <>
      <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg" style={{ display: 'none' }} onChange={escolhido} />
      {tem ? (
        <button onClick={() => onVer?.(registo)} title={`Ver ${registo.anexo_nome || 'documento'}`}
          style={{ ...base, background: '#EDF1F5', color: '#2C4A63' }}>📎</button>
      ) : podeEditar ? (
        <button onClick={() => input.current?.click()}
          title={tabela === 'faturas'
            ? 'Esta fatura não tem documento. Clica para anexar — sem ele não pode ser marcada como paga.'
            : 'Sem fatura/recibo emitido. Clica para anexar.'}
          style={{ ...base, background: '#FDF4E8', color: '#A8762F', border: '1px solid #EFD9B5', fontWeight: 700 }}>📎+</button>
      ) : (
        <span title="Sem documento anexado" style={{ ...base, color: '#D8CCBB' }}>—</span>
      )}
      {tem && podeEditar && (
        <button onClick={() => input.current?.click()} title="Substituir o documento"
          style={{ ...base, background: 'transparent', color: '#C3C7CB', fontSize: 10 }}>⇄</button>
      )}
    </>
  )
}
