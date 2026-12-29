/**
 * O VISOR DE UM DOCUMENTO ANEXADO
 *
 * Havia dois: um no Contas a Pagar e outro na pré-visualização dos mapas. Com
 * o F2 ia nascer um terceiro no Contas a Receber — e três cópias de um visor
 * são três sítios onde corrigir a mesma coisa, com a certeza de se esquecer
 * um. Fica um.
 *
 * Recebe `fonte` já resolvida (ver `anexos.js → fonteDoAnexo`): este
 * componente não sabe nem precisa de saber se o ficheiro veio do balde ou da
 * coluna antiga.
 */

import { ehPdf, ehImagem } from './anexos.js'

export default function VerDocumento({ doc, onFechar, titulo }) {
  if (!doc) return null
  const nome = doc.anexo_nome || 'documento'
  const fonte = doc.fonte || ''

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onFechar?.() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 300,
               display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: '#fff', borderRadius: 16, padding: 20, width: '90vw', maxWidth: 900,
                    maxHeight: '90vh', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#091C2A', overflow: 'hidden',
                        textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            📎 {titulo ? `${titulo} · ` : ''}{nome}
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            {fonte && (
              <a href={fonte} download={nome} target="_blank" rel="noreferrer"
                style={{ background: '#091C2A', color: '#fff', padding: '6px 14px', borderRadius: 7,
                         fontSize: 12, textDecoration: 'none', fontWeight: 600 }}>⬇ Download</a>
            )}
            <button onClick={() => onFechar?.()}
              style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#9DA2A6' }}>✕</button>
          </div>
        </div>

        {/* O tipo sai do NOME. Olhar para o princípio dos bytes deixou de
            servir quando os anexos passaram para o balde: de lá chegam como
            "https://…" e todos os PDFs iriam parar dentro de um <img>. */}
        {!fonte ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: '#7E8388', fontSize: 13 }}>
            Não foi possível abrir este documento.
          </div>
        ) : ehPdf(nome, fonte) ? (
          <iframe src={fonte} title={nome} style={{ flex: 1, minHeight: '70vh', border: 'none', borderRadius: 8 }} />
        ) : ehImagem(nome, fonte) ? (
          <img src={fonte} alt={nome} style={{ maxHeight: '75vh', objectFit: 'contain', borderRadius: 8 }} />
        ) : (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: '#7E8388', fontSize: 13 }}>
            {nome} — usa o Download para abrir.
          </div>
        )}
      </div>
    </div>
  )
}
