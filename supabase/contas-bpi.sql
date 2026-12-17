-- ═══════════════════════════════════════════════════════════════════════════
-- LPX PRIVATE — ERP · Contas do BPI
--
--   · Favorite Closet (Amadeu 07) — id da conta "favcloset_bpi"
--   · LPX Private (Holding)       — id da conta "lpx_bpi"
--
-- Tem de coincidir com src/empresas.js (v158), onde o "BPI" foi acrescentado
-- à lista de bancos das duas. Se correres este SQL sem subir o código, as
-- contas ficam na base mas não aparecem nos menus; se subires o código sem
-- correr isto, o BPI aparece nos menus mas sem conta onde importar o extrato.
-- Faz as duas coisas.
--
-- Correr no SQL Editor do Supabase. Pode ser repetido sem duplicar.
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 1 — ANTES (só lê)
-- ───────────────────────────────────────────────────────────────────────────
SELECT id, empresa_id, empresa_nome, banco, saldo
  FROM contas
 WHERE empresa_id IN ('favcloset', 'lpx')
 ORDER BY empresa_id, banco;
-- Hoje deves ver: favcloset com BCP e RED; lpx com BCP, Revolut e CGD.

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 2 — AS CONTAS
--
-- Mesma convenção das outras: o id é <id da empresa>_<banco em minúsculas>.
--
-- O saldo entra a ZERO de propósito. A aplicação lê o saldo do último
-- movimento importado — um número posto aqui à mão fica desactualizado no dia
-- seguinte e passa a contradizer o extrato.
--
-- O IBAN fica vazio, também de propósito: preenche-o no ecrã das contas,
-- para não andar um número de conta em texto num ficheiro de SQL.
-- ───────────────────────────────────────────────────────────────────────────
INSERT INTO contas (id, empresa_id, empresa_nome, banco, iban, saldo) VALUES
  ('favcloset_bpi', 'favcloset', 'Favorite Closet', 'BPI', '', 0),
  ('lpx_bpi',       'lpx',       'LPX Private',     'BPI', '', 0)
ON CONFLICT (id) DO UPDATE SET
  empresa_nome = EXCLUDED.empresa_nome,
  banco        = EXCLUDED.banco,
  updated_at   = now();
-- O ON CONFLICT não toca no saldo nem no IBAN: correr isto outra vez, depois
-- de teres importado extratos e preenchido o IBAN, não apaga nada disso.

-- ───────────────────────────────────────────────────────────────────────────
-- PARTE 3 — CONFERIR
-- ───────────────────────────────────────────────────────────────────────────
SELECT id, empresa_id, empresa_nome, banco, iban, saldo
  FROM contas
 WHERE empresa_id IN ('favcloset', 'lpx')
 ORDER BY empresa_id, banco;
-- Duas linhas a mais do que na Parte 1, as duas com banco = 'BPI'.

SELECT CASE WHEN count(*) = 2 THEN '✓ as duas contas do BPI existem'
            ELSE '✗ esperava 2, encontrei ' || count(*) END AS veredito
  FROM contas WHERE id IN ('favcloset_bpi', 'lpx_bpi');

-- ═══════════════════════════════════════════════════════════════════════════
-- NOTAS
--
-- 1. ACESSO. Não é preciso mexer em permissões: a conta nova pertence a uma
--    empresa que já existe, e o acesso no ERP é por EMPRESA, não por conta.
--    Quem já via a Favorite Closet ou a LPX Private passa a ver também o BPI.
--
-- 2. IMPORTAR O EXTRATO. O leitor de extratos reconhece as colunas pelo nome
--    do cabeçalho (Data Lançamento / Data Movimento / Data Valor, Descrição,
--    Valor ou Montante, Saldo) e não pelo banco, por isso o ficheiro do BPI
--    deve entrar sem código novo. Se o BPI usar um cabeçalho ou um formato de
--    data que ele não apanhe, manda-me o ficheiro que eu acrescento.
-- ═══════════════════════════════════════════════════════════════════════════
