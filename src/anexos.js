/**
 * ANEXOS — onde vive o ficheiro de uma fatura
 *
 * Até aqui o PDF estava dentro da linha da tabela, na coluna `anexo_b64`, em
 * base64. Isso fez duas coisas más: pôs centenas de MB dentro da base e fez o
 * Contas a Pagar passar do limite de tempo e ficar em branco.
 *
 * Agora o ficheiro vai para o Supabase Storage e na linha fica só o CAMINHO.
 * Mas os que já lá estão continuam onde estão — mudá-los de sítio é um trabalho
 * à parte, que se faz com calma (ver `migrarAnexo`). Portanto, durante algum
 * tempo, uma fatura pode ter o anexo num de dois sítios.
 *
 * É exactamente aí que nasce a classe de erro que já nos mordeu várias vezes:
 * a mesma pergunta — «onde está este anexo?» — respondida em cada ecrã à sua
 * maneira. Então a resposta mora aqui, numa função só, `origemDoAnexo`, e
 * todos os sítios que mostram, descarregam ou pré-visualizam um anexo passam
 * por ela.
 *
 * O cliente do Supabase entra como argumento (como no `escrita.js`) em vez de
 * ser importado aqui em cima: assim este ficheiro corre nos testes sem precisar
 * de uma ligação à base, e a ordem dos passos da migração — que é a parte que
 * tem mesmo de estar certa — pode ser verificada com um cliente de mentira.
 */

export const BALDE = 'anexos'

/* ─────────────────────────────────────────────────────────────────────────
 * ONDE ESTÁ O ANEXO — a única definição
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Responde onde está o anexo de uma linha (fatura ou recebível).
 *
 *   { tipo: 'storage',  caminho }  → está no balde; é preciso um URL assinado
 *   { tipo: 'embutido', b64 }      → está na própria linha, à moda antiga
 *   { tipo: 'nenhum' }             → não há anexo
 *
 * `nome` vem sempre: é o que se mostra e o que dá o tipo de ficheiro.
 *
 * Nota sobre a ordem: `anexo_caminho` GANHA ao `anexo_b64`. Durante a migração
 * uma linha tem os dois por um instante (primeiro escreve-se o caminho, só
 * depois se larga o base64) e nesse instante o bom é o do balde.
 */
export function origemDoAnexo(linha) {
  const nome = String(linha?.anexo_nome || '')
  const caminho = String(linha?.anexo_caminho || '')
  const b64 = String(linha?.anexo_b64 || '')
  if (caminho) return { tipo: 'storage', caminho, nome }
  if (b64) return { tipo: 'embutido', b64, nome }
  return { tipo: 'nenhum', nome }
}

/** Há anexo? Sem ir à base: `anexo_nome` e `anexo_caminho` vêm na listagem. */
export const temAnexo = linha => origemDoAnexo(linha).tipo !== 'nenhum' || !!linha?.anexo_nome

/**
 * É PDF? Decide-se pelo NOME, nunca pelos bytes.
 *
 * Antes isto olhava para o princípio do base64 ("data:application/pdf"). Um
 * URL assinado do balde não começa assim — começa por "https://" — por isso
 * essa pergunta passou a dar sempre «não é PDF», e todos os PDFs migrados
 * iriam para dentro de um <img>, que mostra um ícone partido. O nome do
 * ficheiro é a única coisa que não muda de forma quando o anexo muda de sítio.
 */
export const ehPdf = (nome, fonte = '') =>
  /\.pdf(\?|$)/i.test(String(nome)) || /^data:application\/pdf/i.test(String(fonte))

export const ehImagem = (nome, fonte = '') =>
  /\.(png|jpe?g|gif|webp|bmp|heic)(\?|$)/i.test(String(nome)) || /^data:image\//i.test(String(fonte))

/* ─────────────────────────────────────────────────────────────────────────
 * O CAMINHO DENTRO DO BALDE
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * O nome do ficheiro, limpo para servir de chave no Storage.
 *
 * As faturas chegam com nomes como «Fatura Nº 23 – Água & Luz (Março).pdf»:
 * acentos, espaços, &, parênteses, travessões. O Storage rejeita ou estropia
 * parte disso, e um `/` a meio criaria uma pasta a mais sem ninguém dar por
 * isso. O nome bonito continua a ser mostrado — fica em `anexo_nome`; o que
 * se limpa é só a chave.
 */
export function nomeSeguro(nome) {
  const limpo = String(nome || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // à → a
    .replace(/[^a-zA-Z0-9._-]+/g, '-')                  // o resto → hífen
    .replace(/-+/g, '-')
    .replace(/^[-.]+|-+$/g, '')                         // nem começa por . (ficheiro escondido)
  // Chaves muito compridas são recusadas; corta-se o nome mas guarda-se a
  // extensão, que é quem decide se o visor usa <iframe> ou <img>.
  if (limpo.length <= 80) return limpo || 'anexo'
  const ponto = limpo.lastIndexOf('.')
  const ext = ponto > 0 ? limpo.slice(ponto) : ''
  return limpo.slice(0, 80 - ext.length) + ext
}

/**
 * Onde o ficheiro fica: `faturas/<id>/<nome>`.
 *
 * O id pelo meio dá duas coisas de graça: duas faturas com o ficheiro
 * «fatura.pdf» não se pisam, e apagar os anexos de uma fatura é apagar uma
 * pasta. Substituir o anexo de uma fatura, esse sim, reescreve o mesmo
 * caminho — é o que se quer.
 */
export const caminhoDoAnexo = (tabela, id, nome) =>
  `${tabela}/${String(id)}/${nomeSeguro(nome)}`

/* ─────────────────────────────────────────────────────────────────────────
 * CONVERSÃO
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Transforma um data: URL (o formato antigo) num Blob, para o poder enviar.
 *
 * `atob` rebenta com espaços e quebras de linha no base64 — e um base64
 * guardado em Postgres e trazido de volta traz-nas vezes sem conta. Tira-se
 * tudo o que não seja do alfabeto antes de descodificar.
 */
export function dataUrlParaBlob(dataUrl) {
  const texto = String(dataUrl || '')
  const virgula = texto.indexOf(',')
  if (!texto.startsWith('data:') || virgula < 0) return null
  const cabecalho = texto.slice(5, virgula)
  const tipo = cabecalho.split(';')[0] || 'application/octet-stream'
  if (!/;base64/i.test(cabecalho)) return null
  const cru = texto.slice(virgula + 1).replace(/[^A-Za-z0-9+/=]/g, '')
  try {
    const bin = atob(cru)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: tipo })
  } catch {
    return null
  }
}

/** O tipo MIME a declarar ao enviar, a partir do nome. */
export function tipoPeloNome(nome) {
  const n = String(nome || '').toLowerCase()
  if (n.endsWith('.pdf')) return 'application/pdf'
  if (/\.(jpe?g)$/.test(n)) return 'image/jpeg'
  if (n.endsWith('.png')) return 'image/png'
  if (n.endsWith('.webp')) return 'image/webp'
  if (n.endsWith('.heic')) return 'image/heic'
  return 'application/octet-stream'
}

/* ─────────────────────────────────────────────────────────────────────────
 * ENVIAR E LER
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Põe um ficheiro no balde e devolve o que se grava na linha.
 *
 *   → { ok: true, anexo_nome, anexo_caminho, anexo_b64: '' }
 *   → { ok: false, erro }
 *
 * `upsert: true` para substituir um anexo errado escrever por cima em vez de
 * dar «já existe» e deixar a fatura com o ficheiro antigo.
 *
 * `anexo_b64: ''` vai no resultado de propósito: uma fatura que já tinha anexo
 * embutido e recebe um novo tem de largar o antigo, senão `origemDoAnexo`
 * passa a ver dois e a linha continua a pesar o mesmo.
 */
export async function guardarAnexo({ cliente, tabela = 'faturas', id, ficheiro }) {
  if (!id || !ficheiro) return { ok: false, erro: 'Falta o ficheiro ou o registo.' }
  const nome = ficheiro.name || 'anexo'
  const caminho = caminhoDoAnexo(tabela, id, nome)
  const { error } = await cliente.storage.from(BALDE).upload(caminho, ficheiro, {
    upsert: true,
    contentType: ficheiro.type || tipoPeloNome(nome),
  })
  if (error) return { ok: false, erro: error.message }
  return { ok: true, anexo_nome: nome, anexo_caminho: caminho, anexo_b64: '' }
}

/**
 * Um URL para mostrar ou descarregar o anexo.
 *
 * Assinado e temporário: o balde é privado, não há URL permanente, e isso é
 * de propósito — são faturas de todas as sociedades. Uma hora chega para ver
 * e descarregar, e um link que fuja de um screenshot caduca sozinho.
 */
export async function urlDoAnexo(cliente, caminho, segundos = 3600) {
  if (!caminho) return ''
  const { data, error } = await cliente.storage.from(BALDE)
    .createSignedUrl(caminho, segundos)
  if (error) { console.error('urlDoAnexo:', error.message); return '' }
  return data?.signedUrl || ''
}

/**
 * O endereço de que o visor precisa, venha o anexo de onde vier.
 *
 * É o que os ecrãs chamam: dão-lhe a linha, recebem uma string que serve tal e
 * qual num <iframe src>, num <img src> e num <a href download>. Quem chama não
 * tem de saber se aquilo veio do balde ou da coluna antiga — que é todo o
 * objectivo deste módulo.
 */
export async function fonteDoAnexo(cliente, linha) {
  const o = origemDoAnexo(linha)
  if (o.tipo === 'storage') return await urlDoAnexo(cliente, o.caminho)
  if (o.tipo === 'embutido') return o.b64
  return ''
}

/* ─────────────────────────────────────────────────────────────────────────
 * MIGRAÇÃO — tirar os anexos antigos de dentro da base
 * ───────────────────────────────────────────────────────────────────────── */

/**
 * Muda UM anexo de sítio: base64 na linha → ficheiro no balde.
 *
 * A ordem importa e não é a óbvia:
 *   1.º enviar o ficheiro
 *   2.º gravar o caminho na linha
 *   3.º só então largar o base64
 *
 * Se parar a meio — net abaixo, separador fechado — o pior que acontece é uma
 * linha com o anexo nos dois sítios, e `origemDoAnexo` já decidiu que nesse
 * caso vale o do balde. Pela ordem inversa, uma falha entre o passo 2 e o 3
 * deixava a fatura sem anexo nenhum. Por isso é que isto se faz assim, e por
 * isso é que a migração pode ser interrompida à vontade e retomada depois.
 */
export async function migrarAnexo(cliente, linha, { tabela = 'faturas' } = {}) {
  const o = origemDoAnexo(linha)
  if (o.tipo !== 'embutido') return { ok: true, saltou: true }

  const blob = dataUrlParaBlob(o.b64)
  if (!blob) return { ok: false, erro: 'O anexo não está em data: URL — deixado como está.' }

  const nome = o.nome || 'anexo.pdf'
  const caminho = caminhoDoAnexo(tabela, linha.id, nome)

  const env = await cliente.storage.from(BALDE)
    .upload(caminho, blob, { upsert: true, contentType: blob.type || tipoPeloNome(nome) })
  if (env.error) return { ok: false, erro: env.error.message }

  const p2 = await cliente.from(tabela)
    .update({ anexo_caminho: caminho, anexo_nome: nome }).eq('id', linha.id).select('id')
  if (p2.error) return { ok: false, erro: p2.error.message }
  // Escrita recusada pelas políticas devolve lista vazia SEM erro. Se não se
  // olhasse para isto, a migração dizia «feito» e no fim não tinha mudado nada.
  if (!p2.data || p2.data.length === 0)
    return { ok: false, erro: 'A base não aceitou a alteração (permissões).' }

  const p3 = await cliente.from(tabela).update({ anexo_b64: '' }).eq('id', linha.id).select('id')
  if (p3.error) return { ok: false, erro: `Ficheiro mudado, mas o antigo não se apagou: ${p3.error.message}` }

  return { ok: true, caminho, bytes: blob.size }
}
