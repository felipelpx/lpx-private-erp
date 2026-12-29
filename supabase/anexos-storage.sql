-- ═══════════════════════════════════════════════════════════════════════════
-- LPX PRIVATE — ERP · Anexos para o Supabase Storage (F5)
--
-- O PROBLEMA
--   Os PDFs e as imagens das faturas estão guardados DENTRO da tabela, na
--   coluna `anexo_b64`, em base64. É isso que fez o Contas a Pagar passar do
--   limite de tempo e ficar em branco, e é isso que faz a base crescer para
--   centenas de MB. O base64 ainda por cima engorda o ficheiro em 33%.
--
-- O QUE ISTO FAZ
--   · cria o balde `anexos`, PRIVADO (nada é servido sem autenticação);
--   · dá às pessoas autenticadas permissão para lá pôr e ler ficheiros;
--   · acrescenta `anexo_caminho` às faturas e aos recebíveis — é onde passa a
--     ficar o sítio do ficheiro, em vez do ficheiro.
--
-- O QUE ISTO **NÃO** FAZ
--   Não mexe nos anexos que já lá estão. Os que existem continuam a ser lidos
--   da coluna antiga e a app sabe lidar com os dois — ver `src/anexos.js`.
--   Para os mudar de sítio há um botão no ERP (Utilizadores → Migrar anexos),
--   que os move aos poucos, com o teu utilizador, sem chave nenhuma à solta.
--   Enquanto não o correres, nada parte: só continua grande.
--
-- Correr no SQL Editor do Supabase. Pode ser repetido sem mal.
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 1 — ANTES (só lê)
-- ───────────────────────────────────────────────────────────────────────────
SELECT count(*) FILTER (WHERE anexo_b64 <> '' AND anexo_b64 IS NOT NULL) AS com_anexo,
       pg_size_pretty(COALESCE(sum(length(anexo_b64)), 0)::bigint)       AS peso_em_base64,
       pg_size_pretty(pg_total_relation_size('faturas'))                 AS tabela_inteira
  FROM faturas;

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 2 — ONDE FICA O FICHEIRO
--
-- `anexo_caminho` guarda o caminho dentro do balde, por exemplo
-- "faturas/f_1735.../fatura-outubro.pdf". O `anexo_nome` fica como está: é o
-- que se mostra e o que decide se há anexo, e é lido na listagem.
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE faturas     ADD COLUMN IF NOT EXISTS anexo_caminho text;

-- Os recebíveis ainda não têm anexo nenhum. As três colunas entram já, para o
-- F2 (anexar a fatura emitida em Contas a Receber) não precisar de outra
-- migração a seguir.
ALTER TABLE recebiveis  ADD COLUMN IF NOT EXISTS anexo_nome    text DEFAULT '';
ALTER TABLE recebiveis  ADD COLUMN IF NOT EXISTS anexo_caminho text;

-- Para a ferramenta de migração encontrar depressa o que falta mover.
CREATE INDEX IF NOT EXISTS idx_faturas_por_migrar
  ON faturas (id) WHERE anexo_caminho IS NULL AND anexo_b64 <> '';

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 2b — REFAZER A VISTA DA LISTAGEM
--
-- O Contas a Pagar não lê a tabela: lê a vista `faturas_lista`, que é a tabela
-- menos o `anexo_b64` (foi assim que se resolveu o ecrã em branco). A vista
-- fixa a lista de colunas no momento em que é criada, por isso uma coluna nova
-- NÃO aparece lá sozinha.
--
-- Isto não dá erro nenhum — dá pior: a listagem passa a trazer
-- `anexo_caminho` indefinido em todas as linhas, a app conclui que não há
-- anexo, e o clipe desaparece de todas as faturas migradas. O ficheiro está
-- lá, inteiro, e ninguém lhe chega. Por isso a vista é refeita AQUI, no mesmo
-- script que cria a coluna, em vez de ficar a depender de alguém se lembrar
-- de voltar a correr o faturas-rapidas.sql.
-- ───────────────────────────────────────────────────────────────────────────
DO $$
DECLARE cols text;
BEGIN
  IF to_regclass('public.faturas_lista') IS NULL THEN
    RAISE NOTICE 'A vista faturas_lista ainda não existe — corre primeiro o faturas-rapidas.sql.';
    RETURN;
  END IF;

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'faturas'
     AND column_name <> 'anexo_b64';

  -- CREATE OR REPLACE aceita colunas novas no FIM, que é onde o ALTER TABLE
  -- as põe. Se por alguma razão não aceitar, deita-se abaixo e refaz-se — e
  -- nesse caso é preciso devolver o GRANT, que se perde com a vista.
  BEGIN
    EXECUTE format(
      'CREATE OR REPLACE VIEW public.faturas_lista WITH (security_invoker = true)
         AS SELECT %s FROM public.faturas', cols);
  EXCEPTION WHEN others THEN
    EXECUTE 'DROP VIEW public.faturas_lista';
    EXECUTE format(
      'CREATE VIEW public.faturas_lista WITH (security_invoker = true)
         AS SELECT %s FROM public.faturas', cols);
  END;

  EXECUTE 'GRANT SELECT ON public.faturas_lista TO authenticated';
END $$;

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 3 — O BALDE
--
-- PRIVADO: `public = false`. Um balde público serve qualquer ficheiro a quem
-- souber o URL, sem sessão — e aqui dentro andam faturas de todas as
-- sociedades. A app lê-os por URL assinado, que caduca.
-- ───────────────────────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('anexos', 'anexos', false, 26214400,   -- 25 MB por ficheiro
        ARRAY['application/pdf','image/png','image/jpeg','image/webp','image/heic'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- As permissões. Mesmo critério do resto do ERP (`auth_full_access`): quem
-- está autenticado trabalha; quem não está não vê nada.
DROP POLICY IF EXISTS "anexos_ler"      ON storage.objects;
DROP POLICY IF EXISTS "anexos_escrever" ON storage.objects;
DROP POLICY IF EXISTS "anexos_alterar"  ON storage.objects;
DROP POLICY IF EXISTS "anexos_apagar"   ON storage.objects;

CREATE POLICY "anexos_ler" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'anexos');
CREATE POLICY "anexos_escrever" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'anexos');
CREATE POLICY "anexos_alterar" ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'anexos') WITH CHECK (bucket_id = 'anexos');
-- Apagar fica para quem pode: substituir um anexo errado é preciso, e o
-- ficheiro antigo não deve ficar a ocupar espaço para sempre.
CREATE POLICY "anexos_apagar" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'anexos');

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTE 4 — CONFERIR
-- ═══════════════════════════════════════════════════════════════════════════
SELECT CASE WHEN count(*) = 3 THEN '✓ as colunas novas existem'
            ELSE '✗ só encontrei ' || count(*) || ' de 3' END AS colunas
  FROM information_schema.columns
 WHERE (table_name = 'faturas'    AND column_name = 'anexo_caminho')
    OR (table_name = 'recebiveis' AND column_name IN ('anexo_nome','anexo_caminho'));

SELECT CASE WHEN public = false THEN '✓ o balde «anexos» existe e é privado'
            ELSE '✗ PERIGO: o balde está público — qualquer um com o URL lê as faturas' END AS balde
  FROM storage.buckets WHERE id = 'anexos';

SELECT CASE WHEN count(*) = 4 THEN '✓ as quatro políticas do balde'
            ELSE '✗ só ' || count(*) || ' de 4 políticas' END AS politicas
  FROM pg_policies
 WHERE schemaname = 'storage' AND tablename = 'objects'
   AND policyname LIKE 'anexos_%';

-- A vista tem de trazer a coluna nova, senão o clipe desaparece das faturas
-- migradas sem dar erro nenhum.
SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_schema='public' AND table_name='faturas_lista'
                            AND column_name='anexo_caminho')
            THEN '✓ a listagem já traz o anexo_caminho'
            ELSE '✗ a vista faturas_lista NÃO tem anexo_caminho — os anexos migrados não apareceriam'
       END AS vista;

-- E tem de continuar a NÃO trazer o base64, senão volta o ecrã em branco.
SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns
                              WHERE table_schema='public' AND table_name='faturas_lista'
                                AND column_name='anexo_b64')
            THEN '✓ e continua sem o base64 (é o que a mantém rápida)'
            ELSE '✗ a vista voltou a trazer anexo_b64 — o Contas a Pagar vai passar do tempo'
       END AS vista_sem_b64;

-- Quantos anexos faltam mudar de sítio. É este número que a ferramenta de
-- migração vai baixando até zero.
SELECT count(*) AS anexos_por_migrar,
       pg_size_pretty(COALESCE(sum(length(anexo_b64)), 0)::bigint) AS espaco_a_libertar
  FROM faturas
 WHERE anexo_caminho IS NULL AND anexo_b64 <> '' AND anexo_b64 IS NOT NULL;
