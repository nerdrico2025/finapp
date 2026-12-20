-- =============================================================================
-- MIGRATION: Operações de opções importadas do extrato da corretora
-- Date: 2026-12-20
-- Description: O extrato da Necton (PDF mensal e .xlsx) traz cada compra,
--              venda, vencimento e exercício de opções. Cada linha do extrato
--              é guardada aqui uma única vez (move_key), e as operações da
--              tela Opções (trade_operations) daquela série são remontadas a
--              partir delas: compras e vendas casadas na ordem (FIFO).
--
--              trade_operations.import_key marca as operações montadas do
--              extrato (as cadastradas à mão ficam com NULL).
--
--              Idempotente. Rode no SQL Editor do Supabase.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.option_statement_moves (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid          NOT NULL REFERENCES auth.users(id)       ON DELETE CASCADE,
  entity_id       uuid          REFERENCES public.entities(id)           ON DELETE CASCADE,
  account_id      uuid          REFERENCES public.accounts(id)           ON DELETE SET NULL,
  -- Id estável da linha do extrato (igual no PDF e no .xlsx do mesmo período).
  move_key        text          NOT NULL,
  -- Ordem da linha no extrato, para desempatar movimentos do mesmo dia.
  seq             integer       NOT NULL DEFAULT 0,
  trade_date      date          NOT NULL,
  kind            text          NOT NULL CHECK (kind IN ('buy', 'sell', 'expiry', 'exercise')),
  option_type     text          CHECK (option_type IN ('call', 'put')),
  option_series   text          NOT NULL,
  expiration_date date,
  quantity        numeric(15,2) NOT NULL,
  premium         numeric(15,6),
  fees            numeric(15,2) NOT NULL DEFAULT 0,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (user_id, move_key)
);

CREATE INDEX IF NOT EXISTS option_statement_moves_series_idx
  ON public.option_statement_moves (user_id, option_series);

ALTER TABLE public.option_statement_moves ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "option_statement_moves_select" ON public.option_statement_moves;
DROP POLICY IF EXISTS "option_statement_moves_insert" ON public.option_statement_moves;
DROP POLICY IF EXISTS "option_statement_moves_update" ON public.option_statement_moves;
DROP POLICY IF EXISTS "option_statement_moves_delete" ON public.option_statement_moves;

CREATE POLICY "option_statement_moves_select" ON public.option_statement_moves FOR SELECT
    USING (user_id = auth.uid());
CREATE POLICY "option_statement_moves_insert" ON public.option_statement_moves FOR INSERT
    WITH CHECK (user_id = auth.uid());
CREATE POLICY "option_statement_moves_update" ON public.option_statement_moves FOR UPDATE
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "option_statement_moves_delete" ON public.option_statement_moves FOR DELETE
    USING (user_id = auth.uid());

ALTER TABLE public.trade_operations
  ADD COLUMN IF NOT EXISTS import_key text NULL;

CREATE INDEX IF NOT EXISTS idx_trade_ops_user_series
  ON public.trade_operations (user_id, option_series);

NOTIFY pgrst, 'reload schema';
