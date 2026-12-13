-- =============================================================================
-- MIGRATION: Uma linha por parcela paga (Planejar > Parcelamentos)
-- Date: 2026-12-13
-- Description:
--   Antes, as parcelas pagas eram só um número (paid_installments) mais as
--   despesas do extrato que batiam com match_text, contadas sozinhas.
--   Agora cada parcela paga é um registro em installment_payments, com o
--   número da parcela, a data e, quando veio do extrato, a transação.
--   As despesas que parecem parcelas viram SUGESTÕES na tela e só dão baixa
--   depois que você confirma.
--
--   installment_plans.ignored_transaction_ids guarda as sugestões que você
--   recusou ("Não é esta"), para não aparecerem de novo.
--
--   As parcelas já marcadas como pagas (paid_installments) viram registros
--   1..N. paid_installments e paid_through deixam de ser usados.
--
--   Idempotente. Rode no SQL Editor do Supabase.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.installment_payments (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id         uuid          NOT NULL REFERENCES public.installment_plans(id) ON DELETE CASCADE,
  user_id         uuid          NOT NULL REFERENCES auth.users(id)               ON DELETE CASCADE,
  entity_id       uuid          REFERENCES public.entities(id)                   ON DELETE CASCADE,
  -- Número da parcela (1 = primeira).
  number          integer       NOT NULL CHECK (number >= 1),
  paid_at         date          NOT NULL DEFAULT CURRENT_DATE,
  amount          numeric(14,2),
  -- Transação do extrato que pagou esta parcela (NULL = marcada à mão).
  -- Se a transação for apagada, a parcela continua paga.
  transaction_id  uuid          REFERENCES public.transactions(id)               ON DELETE SET NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (plan_id, number)
);

CREATE INDEX IF NOT EXISTS installment_payments_plan_id_idx ON public.installment_payments (plan_id);
CREATE INDEX IF NOT EXISTS installment_payments_user_id_idx ON public.installment_payments (user_id);
-- Uma transação paga no máximo uma parcela.
CREATE UNIQUE INDEX IF NOT EXISTS installment_payments_transaction_uidx
  ON public.installment_payments (transaction_id) WHERE transaction_id IS NOT NULL;

ALTER TABLE public.installment_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "installment_payments_select" ON public.installment_payments;
DROP POLICY IF EXISTS "installment_payments_insert" ON public.installment_payments;
DROP POLICY IF EXISTS "installment_payments_update" ON public.installment_payments;
DROP POLICY IF EXISTS "installment_payments_delete" ON public.installment_payments;

CREATE POLICY "installment_payments_select" ON public.installment_payments FOR SELECT
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_payments_insert" ON public.installment_payments FOR INSERT
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_payments_update" ON public.installment_payments FOR UPDATE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()))
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_payments_delete" ON public.installment_payments FOR DELETE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));

-- Sugestões recusadas
ALTER TABLE public.installment_plans
  ADD COLUMN IF NOT EXISTS ignored_transaction_ids uuid[] NOT NULL DEFAULT '{}';

-- Parcelas já pagas viram registros 1..N (data = vencimento, ou hoje se ainda
-- não venceu).
INSERT INTO public.installment_payments (plan_id, user_id, entity_id, number, paid_at, amount)
SELECT p.id, p.user_id, p.entity_id, g.n,
       LEAST((p.first_due_date + make_interval(months => g.n - 1))::date, CURRENT_DATE),
       p.installment_amount
FROM public.installment_plans p
CROSS JOIN LATERAL generate_series(1, LEAST(p.paid_installments, p.total_installments)) AS g(n)
ON CONFLICT (plan_id, number) DO NOTHING;

NOTIFY pgrst, 'reload schema';
