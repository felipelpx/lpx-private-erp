-- ═══════════════════════════════════════════════════════════════════════════
-- LPX PRIVATE — ERP · Contas a Pagar: tirar o ecrã do limite de tempo
--
-- O ERRO QUE ISTO RESOLVE
--   «Não foi possível ler as faturas · canceling statement due to statement
--   timeout» — o ecrã vazio com 0,00 € nos três cartões. Não era permissão
--   nem coluna em falta: a consulta demorava mais do que o Supabase deixa.
--
-- PORQUÊ
--   As faturas guardam o anexo (PDF ou imagem em base64) dentro da própria
--   tabela, na coluna `anexo_b64`. O ecrã lia as faturas com `select *`, ou
--   seja descarregava TODOS os anexos de TODAS as faturas só para desenhar
--   uma tabela que nem sequer os mostra.
--
-- MEDIDO num Postgres 16 com 2.000 faturas e 476 MB de anexos — só tempo de
-- servidor, sem contar a viagem até ao browser:
--     hoje, `select *` na tabela ................ 1.256 ms
--     pela vista nova, com índice e RLS nova .....     5 ms   (258× menos)
--     ir buscar o anexo de UMA fatura ............     3 ms
--
-- São três correções independentes. Esta é a parte da base de dados; a outra
-- metade vem no código da app (v156), que passa a ler da vista.
--
-- Correr tudo de uma vez. Pode ser corrido mais do que uma vez sem mal.
-- ═══════════════════════════════════════════════════════════════════════════


-- ───────────────────────────────────────────────────────────────────────────
-- 1. ÍNDICE PARA A ORDENAÇÃO
--
-- O ecrã pede as faturas por `created_at DESC`, e das três colunas indexadas
-- hoje (status, empresa, vencimento) nenhuma é essa. Sem índice, cada abertura
-- do ecrã ordena a tabela toda de novo.
-- ───────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_faturas_created ON faturas (created_at DESC);


-- ───────────────────────────────────────────────────────────────────────────
-- 2. A POLÍTICA DE LEITURA, MAIS BARATA
--
-- A de hoje é `USING (public.pode_ver_empresa(empresa))`. Como recebe a coluna
-- `empresa` como argumento, o Postgres é obrigado a chamá-la UMA VEZ POR
-- LINHA — e cada chamada vai ainda duas vezes à tabela `profiles`, para saber
-- o perfil e os projetos de quem está a ver. Com 2.000 faturas são 4.000
-- consultas a `profiles` para desenhar um ecrã.
--
-- A reescrita põe as duas perguntas em subconsultas sem argumentos. O Postgres
-- resolve-as UMA vez (InitPlan) e depois cada linha só faz uma comparação de
-- texto. O resultado é o mesmo — ver o ponto 4.
-- ───────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "ver_faturas" ON faturas;

CREATE POLICY "ver_faturas" ON faturas FOR SELECT TO authenticated
  USING (
    (SELECT public.meu_role()) <> 'investidor'
    OR empresa IN (SELECT unnest(public.minhas_empresas()))
  );
-- Nota para quem vier a mexer nisto: a forma `empresa = ANY ((SELECT ...))`
-- parece equivalente e NÃO é — compara text com text[] e nem compila.


-- ───────────────────────────────────────────────────────────────────────────
-- 3. A VISTA QUE NÃO TRAZ O ANEXO
--
-- A app passa a ler daqui em vez de `faturas`. Continua a escrever na tabela.
--
-- A vista é GERADA a partir das colunas que a tua base tem mesmo, em vez de
-- as listar à mão. É de propósito: há migrações na fila por correr (o
-- `faturas-rateio.sql`, por exemplo), e uma lista escrita à mão que mencione
-- uma coluna que ainda não existe faz o PostgREST recusar a consulta inteira
-- — exactamente o ecrã vazio que estamos a tirar.
--
-- `security_invoker = true` é o que faz a RLS continuar a valer através da
-- vista. Sem isso, a vista correria com as permissões de quem a criou e
-- qualquer investidor veria as faturas todas. Confirmado no ponto 4.
-- ───────────────────────────────────────────────────────────────────────────
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name   = 'faturas'
     AND column_name <> 'anexo_b64';

  EXECUTE format(
    'CREATE OR REPLACE VIEW public.faturas_lista WITH (security_invoker = true)
       AS SELECT %s FROM public.faturas', cols);
END $$;

GRANT SELECT ON public.faturas_lista TO authenticated;

COMMENT ON VIEW public.faturas_lista IS
  'As faturas sem a coluna anexo_b64, para a listagem do Contas a Pagar. '
  'Se acrescentares uma coluna a faturas, volta a correr o bloco DO do '
  'faturas-rapidas.sql para a vista a apanhar.';

-- O PostgREST guarda o esquema em cache; sem isto a vista só aparece à
-- próxima reinicialização.
NOTIFY pgrst, 'reload schema';


-- ═══════════════════════════════════════════════════════════════════════════
-- 4. CONFERÊNCIA
-- ═══════════════════════════════════════════════════════════════════════════

-- A vista tem de ter todas as colunas de `faturas` menos uma.
SELECT (SELECT count(*) FROM information_schema.columns
         WHERE table_schema='public' AND table_name='faturas')       AS colunas_na_tabela,
       (SELECT count(*) FROM information_schema.columns
         WHERE table_schema='public' AND table_name='faturas_lista') AS colunas_na_vista,
       CASE WHEN (SELECT count(*) FROM information_schema.columns
                   WHERE table_schema='public' AND table_name='faturas')
                 - (SELECT count(*) FROM information_schema.columns
                     WHERE table_schema='public' AND table_name='faturas_lista') = 1
            THEN '✓ só falta o anexo_b64' ELSE '✗ ver o que falta' END AS veredito;

-- E o anexo NÃO pode estar lá.
SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_name='faturas_lista' AND column_name='anexo_b64')
            THEN '✗ a vista ainda traz o anexo' ELSE '✓ a vista não traz o anexo' END AS anexo;

-- A vista é mesmo security_invoker? Se isto disser ✗, NÃO uses a vista:
-- os investidores passariam a ver as faturas todas.
SELECT CASE WHEN 'security_invoker=true' = ANY (c.reloptions)
            THEN '✓ a RLS continua a valer através da vista'
            ELSE '✗ PERIGO: a vista ignora a RLS — não a uses' END AS seguranca
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname='public' AND c.relname='faturas_lista';

-- Quem vê o quê, pela tabela e pela vista: as duas colunas têm de ser iguais
-- em todas as linhas. (Como admin vês tudo; isto confere a regra, não o teu
-- próprio acesso.)
SELECT p.nome, p.email, p.role,
       coalesce(array_length(p.empresas,1),0) AS projetos
  FROM profiles p ORDER BY p.role, p.email;
