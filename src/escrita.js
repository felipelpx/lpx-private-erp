// ─────────────────────────────────────────────────────────────────────────────
// ESCREVER NA BASE SEM PERDER O RESTO
//
// O ecrã e a base de dados andam em passos diferentes: o ecrã já grava um campo
// novo e a migração só corre dias depois. O PostgREST responde a isso
// rejeitando o UPDATE INTEIRO. O que se via era o diálogo a fechar como se
// tivesse guardado, com o número velho na tabela — uma coluna em falta apagava
// em silêncio a alteração toda.
//
// Aqui tira-se a coluna de que ele se queixa e tenta-se outra vez, até o resto
// passar. O que ficou por gravar vem em `ignoradas`, para quem chama o DIZER,
// em vez de o esconder.
//
// Sem React e sem o cliente do Supabase de propósito: assim testa-se isto em
// Node, direto, que é onde as avarias de gravação se apanham depressa.
// ─────────────────────────────────────────────────────────────────────────────

const PADROES_COLUNA_EM_FALTA = [
  /Could not find the '([^']+)' column/i,     // PostgREST, PGRST204
  /column "([^"]+)" of relation/i,            // Postgres, 42703
  /column ([a-z0-9_]+) does not exist/i,
];

/** O nome da coluna de que o erro se queixa, ou null se o erro for outro. */
export function colunaEmFalta(error) {
  const msg = `${error?.message || ""} ${error?.details || ""}`;
  for (const re of PADROES_COLUNA_EM_FALTA) {
    const m = msg.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

/** Campos auxiliares do React (`_frac`, `_semVenda`) nunca são colunas. */
export const semAuxiliares = (o) => Object.fromEntries(
  Object.entries(o || {}).filter(([k]) => !k.startsWith("_")));

// ─────────────────────────────────────────────────────────────────────────────
// DATAS POR PREENCHER
//
// Um <input type="date"> em branco vale "", não null. O Postgres recusa a
// escrita INTEIRA com «invalid input syntax for type date: ""», e o que o
// utilizador vê é a fatura a não ser criada por causa de um campo que ele
// deixou em branco de propósito.
//
// Já estava tratado num campo à mão (o `data_fatura` das faturas) e não nos
// outros — que é como estas coisas reaparecem. Passa a ser tratado aqui, no
// sítio por onde todas as escritas passam, para não haver uma segunda lista
// que alguém se esqueça de actualizar.
//
// Vai pelo NOME da coluna, não pelo valor: "" é um valor legítimo numa
// coluna de texto (umas observações vazias são umas observações vazias), e
// nunca é um valor legítimo numa data.
const NOME_DE_DATA = /^(data|previsao|prev)_|_(data|date|inicio|fim|termo|carta)$|^(vencimento|validade|nascimento)$/i;

/** true se o nome da coluna é de uma data. */
export const pareceData = (nome) => NOME_DE_DATA.test(String(nome || ""));

/**
 * Troca por null as datas que vêm em branco.
 *
 * Só mexe em strings vazias (ou só com espaços) de colunas com nome de data.
 * Tudo o resto passa tal e qual.
 */
export function datasVaziasANull(o) {
  const saida = {};
  for (const [k, v] of Object.entries(o || {})) {
    saida[k] = (typeof v === "string" && v.trim() === "" && pareceData(k)) ? null : v;
  }
  return saida;
}

// ─────────────────────────────────────────────────────────────────────────────
// CARACTERES QUE O POSTGRES NÃO ACEITA
//
// Um extrato do BCP trazia um byte NUL no meio de uma descrição. O PostgREST
// serializa-o em JSON como \u0000, e o Postgres recusa a escrita INTEIRA com
// «unsupported Unicode escape sequence · \u0000 cannot be converted to text
// [22P05]». O que se via era "Erro a guardar · 0 movimentos inseridos": um
// caracter invisível numa linha deitava abaixo o extrato todo.
//
// O NUL não é o único: os outros caracteres de controlo (os que sobram do
// ficheiro quando o banco exporta de um sistema antigo) passam na base mas
// aparecem como lixo na tabela. Tiram-se todos, menos a tabulação e as
// mudanças de linha, que são espaço a sério.
//
// Isto é limpeza do VALOR, ao contrário do `datasVaziasANull`, que vai pelo
// nome da coluna. Por isso aplica-se a qualquer string, aninhada ou não.
const CONTROLO = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Tira os caracteres de controlo de uma string. */
export const semControlos = (s) => String(s).replace(CONTROLO, "");

/**
 * Limpa os caracteres de controlo de todos os textos de um objeto.
 * Percorre o que está aninhado, porque uma coluna jsonb também leva com o
 * mesmo 22P05. Datas, números, null e booleanos passam intactos.
 */
export function semCaracteresInvalidos(v) {
  if (typeof v === "string") return semControlos(v);
  if (Array.isArray(v)) return v.map(semCaracteresInvalidos);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const saida = {};
    for (const [k, x] of Object.entries(v)) saida[k] = semCaracteresInvalidos(x);
    return saida;
  }
  return v;
}

/**
 * Executa a escrita, tirando as colunas que a base diz não ter.
 *
 * @param executar  (corpo) => Promise<{ data, error }> — a chamada ao Supabase
 * @param payload   o que se quer gravar
 * @returns { data, error, ignoradas, semEfeito }
 *
 * `semEfeito` é a armadilha calada: um UPDATE recusado pelo RLS devolve
 * `data: []` com `error: null`. Não é sucesso — é uma recusa sem erro. Já
 * custou caro uma vez, no apagar das previsões do plano de obra.
 */
export async function escreverTolerante(executar, payload, maxTentativas = 8) {
  const ignoradas = [];
  // As datas em branco viram null ANTES da primeira tentativa: de outro
  // modo a base recusa a escrita toda e nem se chega a saber que colunas
  // faltavam.
  const corpo = semCaracteresInvalidos(datasVaziasANull(payload));

  for (let i = 0; i <= maxTentativas; i++) {
    if (Object.keys(corpo).length === 0) {
      return { data: null, ignoradas, semEfeito: false,
               error: { message: "Nenhum dos campos existe na base de dados." } };
    }

    const r = await executar(corpo);
    const data = r?.data, error = r?.error;

    if (!error) {
      const semEfeito = Array.isArray(data) && data.length === 0;
      return { data, error: null, ignoradas, semEfeito };
    }

    const col = colunaEmFalta(error);
    // Um erro que não seja de coluna em falta — ou de uma coluna que já não
    // está no corpo — não se resolve a tentar outra vez.
    if (!col || !(col in corpo)) return { data, error, ignoradas, semEfeito: false };

    delete corpo[col];
    ignoradas.push(col);
  }

  return { data: null, ignoradas, semEfeito: false,
           error: { message: "Demasiadas colunas em falta; nada foi gravado." } };
}

/**
 * Mete (ou substitui) uma linha numa lista, pelo id. É a atualização local que
 * se faz ANTES de a base responder, para o ecrã não continuar a mostrar o
 * número velho enquanto se espera pelo realtime — que pode nem estar ligado
 * naquela tabela.
 *
 * Funde em vez de substituir: a resposta de um UPDATE traz a linha inteira,
 * mas o que se aplica antes de gravar traz só os campos mexidos.
 */
export function aplicarNaLista(lista, linha) {
  const atual = Array.isArray(lista) ? lista : [];
  if (!linha?.id) return atual;
  return atual.some(x => x?.id === linha.id)
    ? atual.map(x => (x?.id === linha.id ? { ...x, ...linha } : x))
    : [linha, ...atual];
}

export default escreverTolerante;
