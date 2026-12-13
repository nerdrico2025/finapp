-- =============================================================================
-- MIGRATION: Rentabilidade da carteira
-- Date: 2026-12-13
-- Description: Guarda, com a posição do extrato, o total da conta (caixa +
--              carteira) no início e no fim do período e os Pix/TED entre
--              contas próprias. Com isso a tela de Investimentos calcula a
--              rentabilidade mês a mês sem precisar do preço de compra.
--
--              Rode depois de 20261213003_investment_positions.sql.
--              Idempotente.
-- =============================================================================

ALTER TABLE public.investment_positions
  ADD COLUMN IF NOT EXISTS period_start date,
  ADD COLUMN IF NOT EXISTS start_total  numeric(15,2),
  ADD COLUMN IF NOT EXISTS end_total    numeric(15,2),
  ADD COLUMN IF NOT EXISTS net_flows    numeric(15,2),
  ADD COLUMN IF NOT EXISTS inflows      numeric(15,2);

NOTIFY pgrst, 'reload schema';
