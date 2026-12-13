-- =============================================================================
-- MIGRATION: Posição da carteira por conta de investimento
-- Date: 2026-12-13
-- Description: O saldo de uma conta de investimento é só o dinheiro em caixa
--              (bate com o extrato). As ações, opções e valores em trânsito
--              ficam aqui, uma linha por conta e data, lidas do "Sumário -
--              Distribuição" do extrato mensal (hoje: PDF da Necton). O
--              patrimônio soma caixa + a posição mais recente de cada conta.
--
--              Idempotente. Rode no SQL Editor do Supabase.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.investment_positions (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid          NOT NULL REFERENCES auth.users(id)       ON DELETE CASCADE,
  entity_id       uuid          REFERENCES public.entities(id)           ON DELETE CASCADE,
  account_id      uuid          NOT NULL REFERENCES public.accounts(id)  ON DELETE CASCADE,
  -- Data da posição (fim do período do extrato).
  reference_date  date          NOT NULL,
  -- Soma das linhas fora a conta corrente (ações + derivativos + em trânsito...).
  total           numeric(15,2) NOT NULL,
  -- [{ "label": "Renda Variável", "amount": 8693.47 }, ...]
  breakdown       jsonb         NOT NULL DEFAULT '[]'::jsonb,
  source          text          NOT NULL DEFAULT 'statement',
  created_at      timestamptz   NOT NULL DEFAULT now(),
  updated_at      timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (account_id, reference_date)
);

CREATE INDEX IF NOT EXISTS investment_positions_user_id_idx ON public.investment_positions (user_id);
CREATE INDEX IF NOT EXISTS investment_positions_account_date_idx ON public.investment_positions (account_id, reference_date DESC);

ALTER TABLE public.investment_positions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "investment_positions_select" ON public.investment_positions;
DROP POLICY IF EXISTS "investment_positions_insert" ON public.investment_positions;
DROP POLICY IF EXISTS "investment_positions_update" ON public.investment_positions;
DROP POLICY IF EXISTS "investment_positions_delete" ON public.investment_positions;

CREATE POLICY "investment_positions_select" ON public.investment_positions FOR SELECT
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "investment_positions_insert" ON public.investment_positions FOR INSERT
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "investment_positions_update" ON public.investment_positions FOR UPDATE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()))
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "investment_positions_delete" ON public.investment_positions FOR DELETE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));

NOTIFY pgrst, 'reload schema';
