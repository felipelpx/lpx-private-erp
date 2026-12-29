import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'
import { datasVaziasANull, escreverTolerante, semAuxiliares, aplicarNaLista, colunaEmFalta } from './escrita.js'

// ─── HELPER: generic realtime table hook ─────────────────────────────────────
function useRealtimeTable(table, queryFn) {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      const { data: result, error: queryError } = await queryFn()
      if (queryError) {
        console.error(`useRealtimeTable[${table}] query error:`, queryError)
        setError(queryError.message || String(queryError))
      } else {
        setError(null)
        if (result) setData(result)
      }
    } catch(e) {
      console.error(`useRealtimeTable[${table}] exception:`, e)
      setError(e?.message || String(e))
    }
    setLoading(false)
  }, [table])

  useEffect(() => {
    const timeout = setTimeout(() => setLoading(false), 6000)
    load().finally(() => clearTimeout(timeout))
    // Channel name único por instância — evita colisão quando o mesmo hook é
    // usado em vários componentes (ex.: useProfiles em App + Utilizadores).
    const ch = supabase.channel(`realtime-${table}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch); clearTimeout(timeout) }
  }, [table, load])

  // ── Aplicar o que a base devolveu, já, na lista que está no ecrã ──────────
  //
  // O tempo real é uma comodidade, não uma garantia. Depender só dele obriga
  // a carregar F5 para ver o que acabámos de gravar sempre que: a tabela não
  // está na publicação `supabase_realtime` do Supabase (é preciso lá pô-la à
  // mão, tabela a tabela), o separador esteve em segundo plano e o socket
  // caiu, a rede oscilou, ou a política de leitura filtra o evento.
  //
  // Como toda a escrita já faz `.select()` e devolve a linha gravada, não há
  // razão para esperar pela volta: aplica-se localmente e, se o evento de
  // tempo real chegar depois, encontra a lista já na mesma forma e não há
  // segundo render (ver aplicarNaLista em src/escrita.js, que devolve o
  // MESMO array quando nada muda).
  const aplicar = useCallback((r, { apagado = null } = {}) => {
    if (r?.error) return r
    if (apagado != null) {
      setData(l => {
        const fora = l.filter(x => String(x?.id) !== String(apagado))
        return fora.length === l.length ? l : fora
      })
      return r
    }
    const linhas = Array.isArray(r?.data) ? r.data : (r?.data ? [r.data] : [])
    linhas.forEach(linha => { if (linha?.id) setData(l => aplicarNaLista(l, linha)) })
    return r
  }, [])

  return { data, loading, error, reload: load, aplicar }
}

// ─── AUTH ─────────────────────────────────────────────────────────────────────
export function useAuth() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) loadProfile(session.user.id)
      else setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null)
      if (session?.user) loadProfile(session.user.id)
      else { setProfile(null); setLoading(false) }
    })
    return () => subscription.unsubscribe()
  }, [])

  const loadProfile = async (id) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', id).single()
    setProfile(data)
    setLoading(false)
  }

  const signIn = (email, password) => supabase.auth.signInWithPassword({ email, password })
  const signOut = () => supabase.auth.signOut()
  return { user, profile, loading, signIn, signOut }
}

// ─── PROFILES ─────────────────────────────────────────────────────────────────
export function useProfiles() {
  const { data, loading, aplicar } = useRealtimeTable('profiles',
    () => supabase.from('profiles').select('*').order('nome'))
  const upsertProfile = (p) => supabase.from('profiles').upsert(p)
  return { profiles: data, loading, upsertProfile }
}

// ─── CONTAS (saldos) ──────────────────────────────────────────────────────────
export function useContas() {
  const { data, loading, aplicar } = useRealtimeTable('contas',
    () => supabase.from('contas').select('*'))
  const updateSaldo = (id, saldo) =>
    supabase.from('contas').update({ saldo, updated_at: new Date().toISOString() }).eq('id', id)
  const upsertConta = (conta) =>
    supabase.from('contas').upsert({ ...conta, updated_at: new Date().toISOString() })
  return { contas: data, loading, updateSaldo, upsertConta }
}

// ─── MOVIMENTOS por conta (com paginação) ────────────────────────────────────
export function useMovimentosByConta(contaId) {
  const [movimentos, setMovimentos] = useState([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!contaId) return
    setLoading(true)
    let all = [], from = 0
    while (true) {
      const { data, error } = await supabase
        .from('movimentos').select('*')
        .eq('conta_id', contaId)
        // seq DESC NULLS LAST → imports recentes (com seq) primeiro;
        // antigos sem seq usam data DESC como tiebreaker
        .order('seq', { ascending: false, nullsFirst: false })
        .order('data', { ascending: false })
        .range(from, from + 999)
      if (error || !data?.length) break
      all = [...all, ...data]
      if (data.length < 1000) break
      from += 1000
    }
    setMovimentos(all)
    setLoading(false)
  }, [contaId])

  useEffect(() => {
    load()
    if (!contaId) return
    const ch = supabase.channel(`realtime-movimentos-${contaId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'movimentos',
        filter: `conta_id=eq.${contaId}`
      }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [contaId, load])

  const saveMovimentos = async (novos, cId) => {
    const id = cId || contaId
    if (!id || !novos?.length) return 0
    const { data: existing } = await supabase.from('movimentos')
      .select('data, movimento, valor, saldo').eq('conta_id', id)
    const keys = new Set((existing || []).map(m => `${m.data}_${m.movimento}_${m.valor}_${m.saldo}`))
    const toInsert = novos
      .filter(m => !keys.has(`${m.data}_${m.movimento}_${m.valor}_${m.saldo}`))
      .map((m, idx) => ({
        conta_id: id,
        empresa_id: m.empresa_id || id.split('_')[0],
        banco: m.banco || '',
        data: m.data, movimento: m.movimento, valor: m.valor,
        saldo: m.saldo || 0,
        categoria: m.catEditada || m.categoria || '',
        detalhes: m.detalhes || '',
        seq: m.seq !== undefined ? m.seq : idx  // preserve Excel order
      }))
    for (let i = 0; i < toInsert.length; i += 200)
      await supabase.from('movimentos').insert(toInsert.slice(i, i + 200))
    return toInsert.length
  }

  const deleteMovimento = (id) => supabase.from('movimentos').delete().eq('id', id)
  const updateMovimento = async (id, updates) => {
    const { data, error } = await supabase.from('movimentos').update(updates).eq('id', id).select()
    if (error) console.error('updateMovimento error:', error)
    return { data, error }
  }

  return { movimentos, loading, saveMovimentos, deleteMovimento, updateMovimento, reload: load }
}

// ─── FATURAS ──────────────────────────────────────────────────────────────────
export function useFaturas() {
  // O `erro` vem para fora de propósito. Sem ele, uma leitura recusada (RLS,
  // uma coluna que deixou de existir, a rede) ficava indistinguível de "não
  // há faturas": o ecrã dizia "Nenhuma fatura encontrada" e os três cartões
  // mostravam 0,00 €, como se a base estivesse vazia. Quem olha não tem como
  // saber que a pergunta nem chegou a ser respondida.
  // Lê de `faturas_lista`, não de `faturas`. A vista é igual à tabela menos a
  // coluna `anexo_b64`, onde moram os PDFs em base64. Com `from('faturas')` o
  // ecrã descarregava TODOS os anexos de TODAS as faturas só para desenhar uma
  // tabela que não os mostra — 1.256 ms de servidor com 2.000 faturas, contra
  // 5 ms pela vista, e era isso que rebentava o limite de tempo do Supabase.
  //
  // A vista é gerada a partir das colunas que a base tem mesmo (ver
  // faturas-rapidas.sql); por isso aqui continua a ser `select('*')` e não uma
  // lista de colunas à mão, que partiria na primeira migração por correr.
  //
  // As escritas continuam a ir à TABELA, e o realtime também escuta a tabela —
  // é o primeiro argumento do useRealtimeTable, que fica `faturas`.
  const { data, loading, error, aplicar } = useRealtimeTable('faturas',
    () => supabase.from('faturas_lista').select('*').order('created_at', { ascending: false }))
  const addFatura = async (f) => {
    const { data, error } = await supabase.from('faturas')
      .insert([datasVaziasANull(f)]).select()
    if (error) console.error('addFatura error:', error)
    return aplicar({ data, error })
  }
  const addFaturas = async (arr) => {
    if (!arr?.length) return { data: [], error: null }
    const { data, error } = await supabase.from('faturas')
      .insert(arr.map(datasVaziasANull)).select()
    if (error) console.error('addFaturas error:', error)
    return aplicar({ data, error })
  }
  const updateFatura = async (id, u) => {
    // Remover o id do payload (primary key, não atualizável)
    const { id: _ignoreId, ...rest } = u || {};
    const { data, error } = await supabase.from('faturas')
      .update(rest).eq('id', id).select()
    if (error) console.error('updateFatura error:', error)
    return aplicar({ data, error })
  }
  const deleteFatura = async (id) => {
    const { data, error } = await supabase.from('faturas').delete().eq('id', id).select();
    if (error) console.error('deleteFatura error:', error);
    return aplicar({ data, error }, { apagado: id })
  };
  return { faturas: data, loading, erro: error, addFatura, addFaturas, updateFatura, deleteFatura,
           lerAnexo }
}

/**
 * O anexo de UMA fatura, lido no momento em que alguém o quer ver.
 *
 * A listagem já não traz `anexo_b64` (ver useFaturas), por isso quem precisa
 * dos bytes — ver o anexo, descarregá-lo, abrir a fatura para editar — pede-os
 * aqui. São 3 ms por fatura, contra mais de um segundo para trazer todos de
 * cada vez que se abre o ecrã.
 *
 * Devolve "" quando a fatura não tem anexo ou a leitura falha: quem chama usa
 * `anexo_nome` para saber se há anexo, e esse vem na listagem.
 */
/**
 * F4 — as saídas do banco que podem ter pago esta fatura.
 *
 * Vai-se buscar só quando alguém abre a janela de conciliação, e só o que
 * interessa: as SAÍDAS da empresa da fatura, numa janela de dois meses à
 * volta da data em que se tencionava pagar.
 *
 * Trazer o extrato todo para o ecrã do Contas a Pagar seria repetir o erro
 * que nos deu o ecrã em branco — são dezenas de milhar de linhas, e a
 * conciliação de uma fatura olha para um punhado delas.
 *
 * A janela é generosa de propósito (60 dias para cada lado): uma fatura
 * prevista para o dia 30 paga-se muitas vezes no início do mês seguinte, e
 * uma janela apertada escondia exactamente o caso normal.
 */
export async function lerMovimentosParaConciliar(fatura, { dias = 60 } = {}) {
  if (!fatura) return []
  const ref = String(fatura.previsao_pagamento || fatura.vencimento || '').slice(0, 10)
  const base = /^\d{4}-\d{2}-\d{2}$/.test(ref) ? new Date(ref + 'T00:00:00') : new Date()
  const iso = (d) => new Date(d).toISOString().slice(0, 10)
  const de = iso(base.getTime() - dias * 86400000)
  const ate = iso(base.getTime() + dias * 86400000)

  let q = supabase.from('movimentos').select('*')
    .lt('valor', 0)                      // só saídas: uma fatura não se paga com uma entrada
    .gte('data', de).lte('data', ate)
    .order('data', { ascending: false }).limit(400)

  // Faturas antigas sem empresa existem; nesse caso não se filtra, senão
  // ficavam sem sugestão nenhuma para sempre.
  if (fatura.empresa) q = q.eq('empresa_id', fatura.empresa)

  const { data, error } = await q
  if (error) { console.error('lerMovimentosParaConciliar:', error.message); return [] }
  return data || []
}

/**
 * X2 — as saídas do banco de um período, para ver quais previsões já estão
 * pagas sem ninguém as ter fechado.
 *
 * Só saídas e só um ano para trás: é para isto que serve, e trazer o extrato
 * inteiro para o ecrã do Fluxo Futuro era repetir o erro que deu o ecrã em
 * branco no Contas a Pagar.
 */
export async function lerSaidasDoPeriodo({ empresas = [], meses = 12 } = {}) {
  const de = new Date(Date.now() - meses * 30 * 86400000).toISOString().slice(0, 10)
  let q = supabase.from('movimentos').select('*')
    .lt('valor', 0).gte('data', de)
    .order('data', { ascending: false }).limit(3000)
  // Sem empresas escolhidas, o ecrã está em "Todos" — não se filtra.
  if (empresas.length) q = q.in('empresa_id', empresas)
  const { data, error } = await q
  if (error) { console.error('lerSaidasDoPeriodo:', error.message); return [] }
  return data || []
}

export async function lerAnexo(id) {
  if (!id) return ''
  const { data, error } = await supabase
    .from('faturas').select('anexo_b64').eq('id', id).maybeSingle()
  if (error) { console.error('lerAnexo:', error.message); return '' }
  return data?.anexo_b64 || ''
}

// ─── PAGAMENTOS EXTRAS ────────────────────────────────────────────────────────
export function usePagamentosExtras() {
  const { data, loading, aplicar } = useRealtimeTable('pagamentos_extras',
    () => supabase.from('pagamentos_extras').select('*').order('data_inicio'))
  const addPagamento = async (p) => {
    const { data, error } = await supabase.from('pagamentos_extras')
      .insert([datasVaziasANull(p)]).select()
    if (error) console.error('addPagamento error:', error)
    return aplicar({ data, error })
  }
  const updatePagamento = async (id, u) => {
    const { data, error } = await supabase.from('pagamentos_extras')
      .update(datasVaziasANull(u)).eq('id', id).select()
    if (error) console.error('updatePagamento error:', error)
    return aplicar({ data, error })
  }
  const deletePagamento = async (id) => {
    const { data, error } = await supabase.from('pagamentos_extras')
      .delete().eq('id', id).select()
    if (error) console.error('deletePagamento error:', error)
    return aplicar({ data, error }, { apagado: id })
  }
  // Em lote, para o plano de obra: um recálculo apaga dezenas de linhas e
  // cria outras tantas. Uma chamada por linha seria lento e deixaria o fluxo
  // a meio caminho se falhasse a meio.
  //
  // É upsert, não insert. Os ids do motor são determinísticos
  // (obra_<empresa>_<tipo>_<data>), por isso bastava uma linha ter escapado ao
  // apagão para o insert rebentar com "duplicate key value violates unique
  // constraint pagamentos_extras_pkey" e o recálculo ficar a meio. Com upsert,
  // correr duas vezes dá o mesmo resultado.
  //
  // As previsões já pagas ou convertidas em fatura não chegam aqui: o
  // planearAplicacao tira-as do que entra (ver src/obra.js), justamente para
  // o upsert não lhes passar por cima.
  const addPagamentos = async (arr) => {
    if (!arr?.length) return { data: [], error: null }
    const { data, error } = await supabase.from('pagamentos_extras')
      .upsert(arr, { onConflict: 'id' }).select()
    if (error) console.error('addPagamentos error:', error)
    return aplicar({ data, error })
  }
  const apagarPagamentos = async (ids) => {
    if (!ids?.length) return { data: [], error: null }
    const { data, error } = await supabase.from('pagamentos_extras')
      .delete().in('id', ids).select()
    if (error) console.error('apagarPagamentos error:', error)
    return { data, error }
  }
  return { pagamentos: data, loading, addPagamento, updatePagamento, deletePagamento,
           addPagamentos, apagarPagamentos }
}

// ─── DESPESAS RECORRENTES ────────────────────────────────────────────────────
// A regra, não as linhas (ver src/recorrentes.js). O fluxo expande-a ao
// desenhar, por isso aqui só se guarda e se lê.
export function useDespesasRecorrentes() {
  const { data, loading, error, aplicar } = useRealtimeTable('despesas_recorrentes',
    () => supabase.from('despesas_recorrentes').select('*').order('descricao'))

  const guardarRecorrente = async (r) => {
    const linha = { ...semAuxiliares(r),
      id: r.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }
    // As colunas de funding podem ainda não existir na base. Sem isto, a
    // gravação INTEIRA era recusada e a regra não ficava gravada — o mesmo
    // buraco que escondeu a comissão a 0.
    const res = await escreverTolerante(
      (c) => supabase.from('despesas_recorrentes').upsert([c], { onConflict: 'id' }).select(),
      linha)
    if (res.error) console.error('guardarRecorrente error:', res.error)
    if (res.ignoradas?.length) console.warn('guardarRecorrente: colunas em falta', res.ignoradas)
    return aplicar(res)
  }
  const apagarRecorrente = async (id) => {
    const { data, error } = await supabase.from('despesas_recorrentes')
      .delete().eq('id', id).select()
    if (error) console.error('apagarRecorrente error:', error)
    return aplicar({ data, error }, { apagado: id })
  }
  // Parar é pôr-lhe uma data de fim, não apagar: o que já passou continua a
  // fazer parte da história do projeto.
  const pararRecorrente = async (id, dataFim) => {
    const { data, error } = await supabase.from('despesas_recorrentes')
      .update({ data_fim: dataFim, ativa: true }).eq('id', id).select()
    if (error) console.error('pararRecorrente error:', error)
    return aplicar({ data, error })
  }

  return { recorrentes: data, loading, error, guardarRecorrente, apagarRecorrente, pararRecorrente }
}

// ─── CAIXA ÚNICO ─────────────────────────────────────────────────────────────
// Todos os lançamentos, de todas as empresas e bancos, numa lista só.
//
// Ao contrário do extrato, que carrega uma conta de cada vez, aqui puxa-se
// tudo — por páginas de mil, que é o máximo que o Supabase devolve de uma vez.
// O RLS continua a mandar: cada pessoa recebe o que já podia ver.
export function useCaixaUnico() {
  const [movimentos, setMovimentos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const pagina = 1000
      let inicio = 0, todos = []
      for (;;) {
        const { data, error } = await supabase.from('movimentos')
          .select('id, conta_id, empresa_id, banco, data, movimento, valor, saldo, categoria, subcategoria, detalhes, seq')
          .order('data', { ascending: false })
          .order('seq', { ascending: false })
          .range(inicio, inicio + pagina - 1)
        if (error) { console.error('useCaixaUnico:', error); setError(error.message || String(error)); break }
        setError(null)
        todos = todos.concat(data || [])
        if (!data || data.length < pagina) break
        inicio += pagina
        // Rede de segurança: nunca mais de 50 mil linhas de uma vez.
        if (todos.length >= 50000) break
      }
      setMovimentos(todos.map(m => ({
        ...m, valor: parseFloat(m.valor) || 0, saldo: parseFloat(m.saldo) || 0,
      })))
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // Alterar aqui altera o extrato: é a mesma linha, na mesma tabela.
  const atualizarMovimento = async (id, campos) => {
    const { data, error } = await supabase.from('movimentos')
      .update(campos).eq('id', id).select()
    if (error) console.error('atualizarMovimento:', error)
    else setMovimentos(ms => ms.map(m => (m.id === id ? { ...m, ...campos } : m)))
    return { data, error }
  }

  return { movimentos, loading, error, reload: load, atualizarMovimento }
}

// ─── PLANOS DE OBRA ──────────────────────────────────────────────────────────
// Um plano por projeto com obra. Os inputs do utilizador vivem aqui; as
// previsões que saem deles vão para pagamentos_extras, marcadas.
// ─── O caixa de uma semana, lido à conta-gotas ──────────────────────────────
// O report de caixa precisa do saldo de há N dias e dos movimentos do meio.
// Não é um hook: são duas consultas feitas SÓ quando se carrega no botão. Em
// hook, o Fluxo Futuro passava a fazer mais duas idas à base sempre que
// abrisse, para uma coisa que se usa uma vez por semana.
// Aqui vivia o `lerCaixaTotal`: o realizado acumulado destas contas desde o
// primeiro movimento. Paginava a tabela de movimentos inteira e servia uma
// única faixa no topo do slide 1 do report de caixa. Essa faixa saiu — o
// report é sobre os últimos dias — e com ela saiu a leitura, em vez de ficar
// a varrer a base de dados para ninguém ver o resultado.

export async function lerCaixaSemana(contaIds = [], de, ate) {
  const ids = (contaIds || []).filter(Boolean)
  if (!ids.length || !de || !ate) return { saldoAnterior: 0, movimentos: [], erro: null }

  // O saldo com que a semana abriu: o último saldo de cada conta ATÉ à data.
  // Lê-se do extrato em vez de se deduzir por subtração — assim, se as duas
  // pontas não fecharem, isso aparece no report em vez de se esconder.
  let saldoAnterior = 0
  const erros = []
  await Promise.all(ids.map(async (cid) => {
    const { data, error } = await supabase
      .from('movimentos').select('saldo')
      .eq('conta_id', cid).lte('data', de)
      .order('data', { ascending: false })
      .order('seq', { ascending: false, nullsFirst: false })
      .limit(1)
    if (error) erros.push(error.message)
    else if (data?.[0]) saldoAnterior += parseFloat(data[0].saldo) || 0
  }))

  const { data: movs, error: e2 } = await supabase
    .from('movimentos')
    .select('data, movimento, detalhes, valor, categoria, subcategoria, conta_id, banco')
    .in('conta_id', ids).gt('data', de).lte('data', ate)
    .order('data', { ascending: true })
  if (e2) erros.push(e2.message)

  return { saldoAnterior, movimentos: movs || [],
           erro: erros.length ? erros.join(" · ") : null }
}

export function useObraPlanos() {
  const { data, loading, error, aplicar } = useRealtimeTable('obra_planos',
    () => supabase.from('obra_planos').select('*').order('empresa'))

  const guardarPlano = async (plano) => {
    const linha = { ...semAuxiliares(plano), id: plano.id || plano.empresa,
                    updated_at: new Date().toISOString() }
    // `avencas` pode ainda não existir como coluna. Sem tolerância, o plano
    // INTEIRO deixava de gravar por causa dela — e o ecrã fechava na mesma.
    const r = await escreverTolerante(
      (c) => supabase.from('obra_planos').upsert([c], { onConflict: 'empresa' }).select(),
      linha)
    if (r.error) console.error('guardarPlano:', r.error)
    if (r.ignoradas?.length) console.warn('guardarPlano: colunas em falta', r.ignoradas)
    return aplicar(r)
  }

  return { planos: data, loading, error, guardarPlano }
}

// ─── MAPAS DE PAGAMENTO ──────────────────────────────────────────────────────
export function useMapasPagamento() {
  const { data: mapas, loading, reload, aplicar } = useRealtimeTable('mapas_pagamento',
    () => supabase.from('mapas_pagamento').select('*').order('created_at', { ascending: false }))

  const addMapa = async (mapa, itens) => {
    // 1. Cria o cabeçalho do mapa
    const { data: created, error: e1 } = await supabase.from('mapas_pagamento').insert([mapa]).select()
    if (e1) { console.error('addMapa cabeçalho:', e1); return { data: null, error: e1 } }
    const mapaId = created?.[0]?.id
    if (!mapaId) return { data: null, error: { message: "Cabeçalho criado mas sem id (RLS?)" } }
    // 2. Insere itens com o mapa_id
    const itensComMapaId = (itens || []).map(it => ({ ...it, mapa_id: mapaId }))
    // Escrita tolerante: o item leva a `obs` (a descrição do gasto, gravada
    // com o mapa para ele não depender da fatura continuar viva), e essa
    // coluna só existe depois de se correr supabase/mapa-obs.sql. Sem
    // tolerância, o PostgREST recusa o INSERT INTEIRO por causa de uma
    // coluna que não conhece — e deixava de se poder criar mapas de todo.
    let linhas = itensComMapaId
    let { data: itensInseridos, error: e2 } =
      await supabase.from('mapas_pagamento_itens').insert(linhas).select()
    // Se a base recusar por causa de uma coluna que não conhece, tira-se essa
    // coluna e tenta-se outra vez — até três vezes, que chega para as colunas
    // novas em cima da mesa. O mesmo detetor que o resto da app usa.
    for (let i = 0; e2 && i < 3; i++) {
      const col = colunaEmFalta(e2)
      if (!col) break
      linhas = linhas.map(({ [col]: _fora, ...resto }) => resto)
      const r = await supabase.from('mapas_pagamento_itens').insert(linhas).select()
      itensInseridos = r.data; e2 = r.error
    }
    if (e2) { console.error('addMapa itens:', e2); return { data: created[0], error: e2 } }
    await reload()
    return { data: { mapa: created[0], itens: itensInseridos || [] }, error: null }
  }

  const updateMapa = async (id, u) => {
    const { id: _i, ...rest } = u || {}
    const { data, error } = await supabase.from('mapas_pagamento').update(rest).eq('id', id).select()
    if (error) console.error('updateMapa error:', error)
    if (!error) await reload()
    return aplicar({ data, error })
  }

  const deleteMapa = async (id) => {
    // ON DELETE CASCADE apaga os itens automaticamente
    const { data, error } = await supabase.from('mapas_pagamento').delete().eq('id', id).select()
    if (error) console.error('deleteMapa error:', error)
    if (!error) await reload()
    return aplicar({ data, error }, { apagado: id })
  }

  return { mapas, loading, reload, addMapa, updateMapa, deleteMapa }
}

// ─── Itens de um mapa de pagamento (paginação simples por mapa_id) ─────────
/**
 * O que já está EM ALGUM mapa de pagamento.
 *
 * Serve para uma coisa só, mas importante: ao acrescentar pagamentos a um
 * mapa (M2), uma fatura que já esteja noutro mapa por aprovar NÃO pode
 * aparecer na lista — senão era paga duas vezes. Não basta excluir o que
 * está neste mapa.
 *
 * Os itens de mapas RECUSADOS não contam: aquele pagamento voltou a estar
 * disponível. Trazido do useItensEmMapa do ERP da Rio Capital.
 *
 * Devolve `chaves` como "tipo_origem:origem_id" (ex.: "fatura:f123",
 * "recorrente:rec_9@2027-01-05").
 */
// ─── BAIXAS DE PREVISÕES ─────────────────────────────────────────────────────
// Quando uma previsão do Fluxo Futuro passa a ter fatura, tem de sair do
// fluxo: senão o custo conta duas vezes, uma como previsão e outra como
// fatura.
//
// Guarda-se a OCORRÊNCIA, não a regra: a parcela 2/4 sai e as outras três
// ficam; a avença de dezembro sai e janeiro continua lá.
//
// Trazido do ERP da Rio Capital. Precisa da tabela `previsoes_baixas`
// (supabase/mapas-edicao.sql).
export function usePrevisoesBaixas() {
  const { data, loading, error, reload } = useRealtimeTable('previsoes_baixas',
    () => supabase.from('previsoes_baixas').select('*'))

  const baixar = async (b) => {
    const linha = { ...b,
      id: b.id || `bx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      data_ocorrencia: String(b.data_ocorrencia).slice(0, 10) }
    // O onConflict é o que impede a mesma ocorrência de ser baixada duas
    // vezes — apoia-se no índice único idx_baixas_ocorrencia.
    const { data: d, error: e } = await supabase.from('previsoes_baixas')
      .upsert([linha], { onConflict: 'origem,origem_id,data_ocorrencia' }).select()
    if (e) { console.error('baixarPrevisao:', e); return { data: null, error: e } }
    // Escrita recusada pela RLS devolve lista vazia e erro nulo — o buraco que
    // já nos enganou antes.
    if (!d?.length) return { data: null, error: { message: 'RLS' }, semEfeito: true }
    await reload()
    return { data: d, error: null }
  }

  // Apagar a fatura devolve a previsão ao fluxo. Sem isto, apagar uma fatura
  // lançada por engano deixava o custo invisível nos dois sítios.
  const anularPorFatura = async (faturaId) => {
    if (!faturaId) return { data: null, error: null }
    const { data: d, error: e } = await supabase.from('previsoes_baixas')
      .delete().eq('fatura_id', faturaId).select('id')
    if (e) { console.error('anularBaixaPorFatura:', e); return { data: null, error: e } }
    await reload()
    return { data: d, error: null }
  }

  const anular = async (id) => {
    const { data: d, error: e } = await supabase.from('previsoes_baixas')
      .delete().eq('id', id).select('id')
    if (e) { console.error('anularBaixa:', e); return { data: null, error: e } }
    if (!d?.length) return { data: null, error: { message: 'RLS' }, semEfeito: true }
    await reload()
    return { data: d, error: null }
  }

  return { baixas: data, loading, error, reload, baixar, anular, anularPorFatura }
}

export function useItensEmMapa() {
  const [chaves, setChaves] = useState(() => new Set())
  const [idsEmMapa, setIdsEmMapa] = useState(() => new Set())
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [mapasRes, itensRes] = await Promise.all([
        supabase.from('mapas_pagamento').select('id,status'),
        supabase.from('mapas_pagamento_itens').select('tipo_origem,origem_id,mapa_id'),
      ])
      if (mapasRes.error) console.error('useItensEmMapa mapas:', mapasRes.error)
      if (itensRes.error) console.error('useItensEmMapa itens:', itensRes.error)
      const recusados = new Set(
        (mapasRes.data || []).filter(m => m.status === 'recusado').map(m => m.id))
      const ks = new Set(), fs = new Set()
      ;(itensRes.data || []).forEach(it => {
        if (it.mapa_id && recusados.has(it.mapa_id)) return
        if (!it.origem_id) return
        ks.add(`${it.tipo_origem}:${it.origem_id}`)
        if (it.tipo_origem === 'fatura') fs.add(it.origem_id)
      })
      setChaves(ks); setIdsEmMapa(fs)
    } catch (e) { console.warn('useItensEmMapa:', e) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    // Rede de segurança: se a leitura ficar pendurada, o ecrã destranca ao fim
    // de 6 segundos em vez de ficar eternamente "a carregar".
    const timeout = setTimeout(() => setLoading(false), 6000)
    load().finally(() => clearTimeout(timeout))
    const sufixo = Math.random().toString(36).slice(2, 10)
    const ch = supabase.channel(`itens-em-mapa-${sufixo}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mapas_pagamento_itens' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mapas_pagamento' }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch); clearTimeout(timeout) }
  }, [load])

  return { chaves, idsEmMapa, loading, reload: load }
}

export function useMapaItens(mapaId) {
  const [itens, setItens] = useState([])
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    if (!mapaId) { setItens([]); setLoading(false); return }
    const { data, error } = await supabase
      .from('mapas_pagamento_itens').select('*').eq('mapa_id', mapaId).order('created_at')
    if (!error && data) setItens(data)
    setLoading(false)
  }, [mapaId])
  useEffect(() => {
    setLoading(true)
    load()
    if (!mapaId) return
    const ch = supabase.channel(`mp-itens-${mapaId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mapas_pagamento_itens', filter: `mapa_id=eq.${mapaId}` }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [mapaId, load])
  return { itens, loading, reload: load }
}

// ─── FRACOES ──────────────────────────────────────────────────────────────────
export function useFracoes() {
  const [fracoes, setFracoes] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const timeout = setTimeout(() => setLoading(false), 5000)
    supabase.from('fracoes').select('*').order('projeto').order('fracao')
      .then(({ data }) => {
        if (data) setFracoes(data)
        setLoading(false)
        clearTimeout(timeout)
      })
      .catch(() => { setLoading(false); clearTimeout(timeout) })
    const ch = supabase.channel(`realtime-fracoes-${Math.random().toString(36).slice(2,10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fracoes' }, () => {
        supabase.from('fracoes').select('*').order('projeto').order('fracao')
          .then(({ data }) => { if (data) setFracoes(data) })
      }).subscribe()
    return () => { supabase.removeChannel(ch); clearTimeout(timeout) }
  }, [])

  // Atualização otimista + erro devolvido. Antes a escrita era disparada sem
  // await e o estado local só mudava se o realtime entregasse o evento — se
  // falhasse, o ecrã revertia sozinho e parecia que "não guardava".
  const upsertFracao = async (f) => {
    const linha = { ...f, updated_at: new Date().toISOString() }
    delete linha._frac
    delete linha._semVenda
    const anterior = fracoes
    setFracoes(list => {
      const existe = list.some(x => x.id === linha.id)
      return existe ? list.map(x => (x.id === linha.id ? { ...x, ...linha } : x)) : [...list, linha]
    })
    const { data, error } = await supabase.from('fracoes')
      .upsert(datasVaziasANull(linha)).select()
    if (error) {
      console.error('upsertFracao:', error)
      setFracoes(anterior)          // repõe o que estava
    }
    return { data, error }
  }

  const deleteFracao = async (id) => {
    const anterior = fracoes
    setFracoes(list => list.filter(x => x.id !== id))
    const { error } = await supabase.from('fracoes').delete().eq('id', id)
    if (error) { console.error('deleteFracao:', error); setFracoes(anterior) }
    return { error }
  }

  return { fracoes, loading, upsertFracao, deleteFracao }
}

// ─── VENDAS ───────────────────────────────────────────────────────────────────
export function useVendas() {
  const [vendas, setVendas] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const timeout = setTimeout(() => setLoading(false), 5000)
    supabase.from('vendas').select('*').order('data', { ascending: false })
      .then(({ data }) => {
        if (data) setVendas(data)
        setLoading(false)
        clearTimeout(timeout)
      })
      .catch(() => { setLoading(false); clearTimeout(timeout) })
    const ch = supabase.channel(`realtime-vendas-${Math.random().toString(36).slice(2,10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vendas' }, () => {
        supabase.from('vendas').select('*').order('data', { ascending: false })
          .then(({ data }) => { if (data) setVendas(data) })
      }).subscribe()
    return () => { supabase.removeChannel(ch); clearTimeout(timeout) }
  }, [])

  // A tabela só se atualizava quando o realtime devolvesse a alteração. Se o
  // realtime não estiver ligado nesta tabela — ou simplesmente demorar — o
  // ecrã continuava a mostrar o número velho depois de guardar, como se não
  // tivesse guardado nada. As frações já faziam isto bem: escreve-se já no
  // estado local e, se a base recusar, repõe-se.
  const aplicarLocal = (linha) => setVendas(list => aplicarNaLista(list, linha))

  const upsertVenda = async (v) => {
    const corpo = { ...semAuxiliares(v), updated_at: new Date().toISOString() }
    const anterior = vendas
    aplicarLocal(corpo)
    const r = await escreverTolerante(
      (c) => supabase.from('vendas').upsert(c).select(), corpo)
    if (r.error) { console.error('upsertVenda error:', r.error); setVendas(anterior) }
    else if (r.semEfeito) setVendas(anterior)
    else if (r.data?.[0]) aplicarLocal(r.data[0])
    if (r.ignoradas?.length) console.warn('upsertVenda: colunas em falta', r.ignoradas)
    return r
  }

  const updateVenda = async (id, u) => {
    const corpo = semAuxiliares(u)
    delete corpo.id
    const anterior = vendas
    aplicarLocal({ id, ...corpo })
    const r = await escreverTolerante(
      (c) => supabase.from('vendas').update(c).eq('id', id).select(), corpo)
    if (r.error) { console.error('updateVenda error:', r.error); setVendas(anterior) }
    // `data: []` sem erro é a recusa calada do RLS: não gravou, repõe-se.
    else if (r.semEfeito) setVendas(anterior)
    else if (r.data?.[0]) aplicarLocal(r.data[0])
    if (r.ignoradas?.length) console.warn('updateVenda: colunas em falta', r.ignoradas)
    return r
  }
  const deleteVenda = (id) => supabase.from('vendas').delete().eq('id', id)
  return { vendas, loading, upsertVenda, updateVenda, deleteVenda }
}

// ─── ORCAMENTO ────────────────────────────────────────────────────────────────
export function useOrcamento() {
  const { data, loading, aplicar } = useRealtimeTable('orcamento',
    () => supabase.from('orcamento').select('*').order('empresa_id').order('categoria'))
  // Devolve { data, error } como os outros: o ecrã do Real × Orçado precisa
  // de saber se a gravação passou para pintar a célula e não mentir ao
  // utilizador que o número ficou guardado.
  const upsertOrcamento = async (row) => {
    const { data, error } = await supabase.from('orcamento')
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'id' }).select()
    if (error) console.error('upsertOrcamento error:', error)
    return aplicar({ data, error })
  }
  const deleteOrcamento = async (id) => {
    const { data, error } = await supabase.from('orcamento').delete().eq('id', id).select()
    if (error) console.error('deleteOrcamento error:', error)
    return aplicar({ data, error }, { apagado: id })
  }
  return { orcamento: data, loading, upsertOrcamento, deleteOrcamento }
}

// ─── MOVIMENTOS COUNTS por conta — fonte de verdade pós-import ───────────────
// Retorna { [conta_id]: count } com reatividade em tempo real.
// Usado pelo ExtratosView para mostrar o nº REAL de movimentos por conta,
// independentemente do snapshot estático em caixa_unico_v2.json.
export function useMovimentosCounts() {
  const [counts, setCounts] = useState({})

  const load = useCallback(async () => {
    try {
      // Trazer apenas conta_id (paginado) e agregar no cliente
      let all = [], from = 0
      while (true) {
        const { data, error } = await supabase
          .from('movimentos').select('conta_id')
          .range(from, from + 999)
        if (error || !data?.length) break
        all = all.concat(data)
        if (data.length < 1000) break
        from += 1000
      }
      const agg = {}
      for (const r of all) agg[r.conta_id] = (agg[r.conta_id] || 0) + 1
      setCounts(agg)
    } catch (e) { console.warn('useMovimentosCounts error:', e) }
  }, [])

  useEffect(() => {
    load()
    const ch = supabase.channel('realtime-movimentos-counts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'movimentos' }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [load])

  return { counts, reload: load }
}

// ─── SALDOS ATUAIS por conta — saldo do movimento MAIS RECENTE ───────────────
// Retorna { [conta_id]: saldo } usando o saldo do último movimento (seq mais alto
// e/ou data mais recente) de cada conta. Reativo a alterações na tabela.
export function useSaldosAtuais(contaIds = []) {
  const [saldos, setSaldos] = useState({})
  // estabilizar a lista de ids como string para evitar re-runs infinitos
  const idsKey = JSON.stringify((contaIds || []).slice().sort())

  const load = useCallback(async () => {
    try {
      const ids = JSON.parse(idsKey)
      if (!ids.length) { setSaldos({}); return }
      const out = {}
      // Faz queries em paralelo, uma por conta — cada uma pede o último mov
      await Promise.all(ids.map(async (cid) => {
        const { data, error } = await supabase
          .from('movimentos').select('saldo')
          .eq('conta_id', cid)
          .order('seq', { ascending: false, nullsFirst: false })
          .order('data', { ascending: false })
          .limit(1)
        if (!error && data?.[0]) out[cid] = parseFloat(data[0].saldo) || 0
      }))
      setSaldos(out)
    } catch (e) { console.warn('useSaldosAtuais error:', e) }
  }, [idsKey])

  useEffect(() => {
    load()
    const ch = supabase.channel(`realtime-saldos-atuais-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'movimentos' }, load)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [load])

  return { saldos, reload: load }
}

// ─── SALDOS NUMA DATA específica ─────────────────────────────────────────────
// Para cada conta_id, busca o saldo do ÚLTIMO movimento até à data dada (inclusive).
// Útil para comparações Data Anterior vs Data Atual.
export function useSaldosNaData(contaIds = [], dataISO) {
  const [saldos, setSaldos] = useState({})
  const [loading, setLoading] = useState(false)
  const idsKey = JSON.stringify((contaIds || []).slice().sort())

  const load = useCallback(async () => {
    try {
      const ids = JSON.parse(idsKey)
      if (!ids.length || !dataISO) { setSaldos({}); return }
      setLoading(true)
      const out = {}
      await Promise.all(ids.map(async (cid) => {
        const { data, error } = await supabase
          .from('movimentos').select('saldo, data, seq')
          .eq('conta_id', cid)
          .lte('data', dataISO)
          .order('data', { ascending: false })
          .order('seq', { ascending: false, nullsFirst: false })
          .limit(1)
        if (!error && data?.[0]) out[cid] = parseFloat(data[0].saldo) || 0
        else out[cid] = 0
      }))
      setSaldos(out)
      setLoading(false)
    } catch (e) {
      console.warn('useSaldosNaData error:', e)
      setLoading(false)
    }
  }, [idsKey, dataISO])

  useEffect(() => { load() }, [load])

  return { saldos, loading, reload: load }
}


// ─── MOVIMENTOS de VÁRIAS contas num período ─────────────────────────────────
// Usado pelo painel de Investor Relations, que precisa de agregar por categoria
// e por mês em vez de listar conta a conta.
export function useMovimentosPeriodo(contaIds = [], de = null, ate = null) {
  const [movimentos, setMovimentos] = useState([])
  const [loading, setLoading] = useState(false)
  const idsKey = JSON.stringify((contaIds || []).slice().sort())

  const load = useCallback(async () => {
    const ids = JSON.parse(idsKey)
    if (!ids.length) { setMovimentos([]); return }
    setLoading(true)
    try {
      // Paginação: o Supabase devolve no máximo 1000 linhas por pedido
      const pagina = 1000
      let inicio = 0
      let todos = []
      for (;;) {
        let q = supabase.from('movimentos')
          .select('conta_id, empresa_id, banco, data, movimento, valor, saldo, categoria, subcategoria, seq')
          .in('conta_id', ids)
          .order('data', { ascending: true })
          .order('seq', { ascending: true })
          .range(inicio, inicio + pagina - 1)
        if (de) q = q.gte('data', de)
        if (ate) q = q.lte('data', ate)
        const { data, error } = await q
        if (error) { console.warn('useMovimentosPeriodo:', error.message); break }
        todos = todos.concat(data || [])
        if (!data || data.length < pagina) break
        inicio += pagina
      }
      setMovimentos(todos.map(m => ({ ...m, valor: parseFloat(m.valor) || 0, saldo: parseFloat(m.saldo) || 0 })))
    } finally { setLoading(false) }
  }, [idsKey, de, ate])

  useEffect(() => { load() }, [load])
  return { movimentos, loading, reload: load }
}

// ─── RECEBÍVEIS (Contas a Receber) ───────────────────────────────────────────
export function useRecebiveis() {
  const { data, loading, aplicar } = useRealtimeTable('recebiveis',
    () => supabase.from('recebiveis').select('*').order('data_prevista'))
  const addRecebivel = async (r) => {
    const { data, error } = await supabase.from('recebiveis').insert([r]).select()
    if (error) console.error('addRecebivel:', error)
    return aplicar({ data, error })
  }
  const updateRecebivel = async (id, u) => {
    const { data, error } = await supabase.from('recebiveis')
      .update({ ...u, updated_at: new Date().toISOString() }).eq('id', id).select()
    if (error) console.error('updateRecebivel:', error)
    return aplicar({ data, error })
  }
  const deleteRecebivel = async (id) => {
    const { error } = await supabase.from('recebiveis').delete().eq('id', id)
    if (error) console.error('deleteRecebivel:', error)
    return aplicar({ error }, { apagado: id })
  }
  return { recebiveis: data, loading, addRecebivel, updateRecebivel, deleteRecebivel }
}

// ─── QUESTIONAMENTOS (perguntas dos investidores sobre lançamentos) ──────────
// O RLS (migração v11) trata do isolamento: o investidor só recebe as suas,
// o gestor recebe todas. Aqui não é preciso filtrar nada por role.
export function useQuestionamentos() {
  const { data, loading, error, reload } = useRealtimeTable('questionamentos',
    () => supabase.from('questionamentos').select('*').order('created_at', { ascending: false }))

  const addQuestionamento = async (q) => {
    const { data, error } = await supabase.from('questionamentos').insert([q]).select()
    if (error) console.error('addQuestionamento:', error)
    return { data, error }
  }
  const updateQuestionamento = async (id, u) => {
    const { data, error } = await supabase.from('questionamentos').update(u).eq('id', id).select()
    if (error) console.error('updateQuestionamento:', error)
    return { data, error }
  }
  const deleteQuestionamento = async (id) => {
    const { error } = await supabase.from('questionamentos').delete().eq('id', id)
    if (error) console.error('deleteQuestionamento:', error)
    return { error }
  }
  // Marca uma questão como lida por este gestor (é o que apaga o contador)
  const marcarLida = async (q, userId) => {
    if (!q?.id || !userId) return
    const lidos = Array.isArray(q.lido_por) ? q.lido_por : []
    if (lidos.includes(userId)) return
    await supabase.from('questionamentos')
      .update({ lido_por: [...lidos, userId] }).eq('id', q.id)
  }

  return {
    questionamentos: data, loading, error, reload,
    addQuestionamento, updateQuestionamento, deleteQuestionamento, marcarLida,
  }
}

// ─── APURAMENTO DE IVA ───────────────────────────────────────────────────────
// Lê a view `vw_iva_documentos` (migração v14), que junta num só sítio as
// faturas de fornecedores e as faturas emitidas a clientes, já com o mês e o
// trimestre da data de EMISSÃO calculados. A view herda o RLS das tabelas de
// origem, por isso um investidor continua a ver só o que já via.
//
// A subscrição é às duas tabelas de base, não à view: é delas que vêm os
// eventos de realtime, e é por isso que o ecrã se atualiza sozinho quando uma
// fatura entra, é corrigida ou apagada — venha do ERP, de um script ou de
// outro utilizador.
export function useIvaDocumentos() {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    const { data: r, error: e } = await supabase.from('vw_iva_documentos')
      .select('*').order('data_fatura', { ascending: false })
    if (e) { console.error('useIvaDocumentos:', e); setError(e.message || String(e)) }
    else { setError(null); setData(r || []) }
    setLoading(false)
  }, [])

  useEffect(() => {
    const timeout = setTimeout(() => setLoading(false), 8000)
    load().finally(() => clearTimeout(timeout))
    const sufixo = Math.random().toString(36).slice(2, 10)
    const ch = supabase.channel(`realtime-iva-${sufixo}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'faturas' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recebiveis' }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch); clearTimeout(timeout) }
  }, [load])

  // Gravar uma correcção de IVA feita no ecrã do apuramento. A view é só de
  // leitura: escreve-se na tabela de origem, que o `tipo` identifica.
  //
  // O realtime acima apanha a alteração e recarrega sozinho — não é preciso
  // chamar reload() a seguir.
  const guardarDocumento = async (doc, campos) => {
    const tabela = doc?.tipo === 'cliente' ? 'recebiveis' : 'faturas'
    const { data: r, error: e } = await supabase.from(tabela)
      .update(campos).eq('id', doc.id).select()
    if (e) console.error('guardarDocumento:', e)
    else if (!r || r.length === 0) {
      return { data: r, error: { message:
        `Nada foi alterado em ${tabela}. Falta política UPDATE no RLS, ou a linha já não existe.` } }
    }
    return { data: r, error: e }
  }

  return { documentos: data, loading, error, reload: load, guardarDocumento }
}

export function useIvaPagamentos() {
  const { data, loading, error, reload } = useRealtimeTable('iva_pagamentos',
    () => supabase.from('iva_pagamentos').select('*'))
  const marcarPago = async (p) => {
    const id = `iva_${p.empresa}_${p.ano}_${p.trimestre}`
    const { data, error } = await supabase.from('iva_pagamentos')
      .upsert([{ ...p, id }], { onConflict: 'empresa,ano,trimestre' }).select()
    if (error) console.error('marcarPago:', error)
    return { data, error }
  }
  const anularPagamento = async (empresa, ano, trimestre) => {
    const { error } = await supabase.from('iva_pagamentos').delete()
      .eq('empresa', empresa).eq('ano', ano).eq('trimestre', trimestre)
    if (error) console.error('anularPagamento:', error)
    return { error }
  }
  return { pagamentos: data, loading, error, reload, marcarPago, anularPagamento }
}
