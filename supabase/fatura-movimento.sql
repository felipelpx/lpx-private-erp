-- ═══════════════════════════════════════════════════════════════════════════
-- LPX PRIVATE — ERP · Ligar a fatura ao movimento bancário (F4)
--
-- O QUE ISTO RESOLVE
--   Hoje marca-se uma fatura como paga e fica-se sem saber QUAL dos
--   lançamentos do banco a pagou. Quando no fim do mês o extrato tem uma saída
--   de 4.312,80 € e três faturas desse valor, não há maneira de dizer qual é
--   qual sem ir ao papel. E ao contrário também: olha-se para um movimento de
--   saída e não se sabe a que fatura corresponde.
--
-- O QUE ISTO FAZ
--   · `faturas.movimento_id` — qual o lançamento do banco que pagou esta fatura
--   · uma vista `movimentos_com_fatura` para o caminho inverso
--   · refaz a `faturas_lista`, para a coluna nova chegar à listagem
--
-- Correr no SQL Editor do Supabase. Pode ser repetido sem mal.
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 1 — A LIGAÇÃO
--
-- ON DELETE SET NULL, e não CASCADE: se alguém reimportar um extrato e os
-- movimentos forem substituídos, a FATURA não pode desaparecer com eles. Fica
-- apenas por ligar outra vez — que é um aborrecimento, ao passo que perder a
-- fatura é perder o documento.
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS movimento_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'faturas_movimento_fk') THEN
    ALTER TABLE faturas
      ADD CONSTRAINT faturas_movimento_fk
      FOREIGN KEY (movimento_id) REFERENCES movimentos(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Um movimento paga UMA fatura. Sem isto, enganar-se a escolher o lançamento
-- deixava duas faturas a apontar para a mesma saída do banco — e a conciliação
-- dava certo nas duas, com o dinheiro a sair uma vez só.
--
-- É um índice parcial para os NULL não contarem: há milhares de faturas sem
-- movimento, e todas elas têm de poder coexistir.
CREATE UNIQUE INDEX IF NOT EXISTS idx_faturas_movimento_unico
  ON faturas (movimento_id) WHERE movimento_id IS NOT NULL;

-- Para «que faturas tem este movimento?» não varrer a tabela toda.
CREATE INDEX IF NOT EXISTS idx_faturas_por_movimento
  ON faturas (movimento_id) WHERE movimento_id IS NOT NULL;

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 2 — O CAMINHO INVERSO
--
-- «Cada movimento de saída mostra a fatura», que é a outra metade do critério.
-- security_invoker para a RLS das faturas continuar a valer: sem isso, esta
-- vista mostrava a um investidor o fornecedor e o número de faturas de
-- projetos que não são dele.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.movimentos_com_fatura
  WITH (security_invoker = true) AS
SELECT m.*,
       f.id           AS fatura_id,
       f.fatura       AS fatura_numero,
       f.fornecedor   AS fatura_fornecedor,
       f.valor        AS fatura_valor,
       f.anexo_nome   AS fatura_anexo_nome
  FROM public.movimentos m
  LEFT JOIN public.faturas f ON f.movimento_id = m.id;

GRANT SELECT ON public.movimentos_com_fatura TO authenticated;

COMMENT ON VIEW public.movimentos_com_fatura IS
  'Movimentos com a fatura que cada um pagou (F4). LEFT JOIN: um movimento '
  'sem fatura continua a aparecer, com os campos da fatura a NULL.';

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 3 — A LISTAGEM TEM DE TRAZER A COLUNA NOVA
--
-- Mesmo problema do anexo_caminho: a vista fixa as colunas quando é criada, e
-- uma coluna nova não aparece lá sozinha. Sem isto, o ecrã nunca saberia que
-- uma fatura já está ligada e oferecia ligá-la outra vez.
-- ───────────────────────────────────────────────────────────────────────────
DO $$
DECLARE cols text;
BEGIN
  IF to_regclass('public.faturas_lista') IS NULL THEN
    RAISE NOTICE 'A vista faturas_lista não existe — corre primeiro o faturas-rapidas.sql.';
    RETURN;
  END IF;

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'faturas'
     AND column_name <> 'anexo_b64';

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

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTE 4 — CONFERIR
-- ═══════════════════════════════════════════════════════════════════════════
SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_name='faturas' AND column_name='movimento_id')
            THEN '✓ faturas.movimento_id existe'
            ELSE '✗ a coluna não foi criada' END AS coluna;

SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname='faturas_movimento_fk')
            THEN '✓ e aponta mesmo para movimentos (com ON DELETE SET NULL)'
            ELSE '✗ sem chave estrangeira: um id inventado passava' END AS fk;

SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_indexes
                          WHERE indexname='idx_faturas_movimento_unico')
            THEN '✓ um movimento não pode pagar duas faturas'
            ELSE '✗ sem o índice único, duas faturas podiam apontar à mesma saída' END AS unico;

SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_name='faturas_lista' AND column_name='movimento_id')
            THEN '✓ a listagem já traz o movimento_id'
            ELSE '✗ a vista faturas_lista não tem movimento_id' END AS vista;

SELECT CASE WHEN 'security_invoker=true' = ANY(reloptions)
            THEN '✓ movimentos_com_fatura respeita a RLS'
            ELSE '✗ PERIGO: a vista mostra faturas de projetos alheios' END AS rls
  FROM pg_class WHERE relname='movimentos_com_fatura';

-- Quantos pagamentos estão por conciliar. É este número que vai descendo à
-- medida que as faturas pagas forem sendo ligadas ao extrato.
SELECT count(*) FILTER (WHERE movimento_id IS NULL) AS pagas_por_conciliar,
       count(*) FILTER (WHERE movimento_id IS NOT NULL) AS ja_conciliadas
  FROM faturas WHERE status IN ('Pago', 'Paga');
