-- =============================================================================
-- MIGRATION: Tipo "Compras" nos parcelamentos + receita mensal do orçamento
-- Date: 2026-12-13
-- Description:
--   1) installment_plans.kind aceita 'purchase' (Compras: crediário, boleto
--      parcelado, carnê). Compras no cartão continuam automáticas.
--   2) entities.monthly_income: receita mensal informada na tela Orçamentos,
--      base para o "% da receita" de cada orçamento. NULL = não informada.
--
--   Idempotente. Rode no SQL Editor do Supabase.
-- =============================================================================

-- 1) Compras nos parcelamentos
ALTER TABLE public.installment_plans
  DROP CONSTRAINT IF EXISTS installment_plans_kind_check;
ALTER TABLE public.installment_plans
  ADD CONSTRAINT installment_plans_kind_check
  CHECK (kind IN ('purchase', 'financing', 'consortium', 'loan', 'debt', 'other'));

-- 2) Receita mensal para o orçamento
ALTER TABLE public.entities
  ADD COLUMN IF NOT EXISTS monthly_income numeric(14,2)
  CHECK (monthly_income IS NULL OR monthly_income >= 0);

NOTIFY pgrst, 'reload schema';
