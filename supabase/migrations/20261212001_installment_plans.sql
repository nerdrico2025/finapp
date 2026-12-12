-- =============================================================================
-- MIGRATION: Parcelamentos cadastrados à mão (financiamento, consórcio, dívidas)
-- Date: 2026-12-12
-- Description: Tabela para a tela Planejar > Parcelamentos. As compras
--              parceladas do cartão NÃO usam esta tabela: são montadas na hora a
--              partir do "(3/10)" / "PARC 03/10" das transações importadas.
--
--              Parcelas pagas = paid_installments (o que você informou ou marcou)
--              + transações de despesa com data DEPOIS de paid_through cuja
--              descrição contém match_text e cujo valor fica a até 15% de
--              installment_amount.
--
--              Idempotente. Rode no SQL Editor do Supabase e depois:
--              NOTIFY pgrst, 'reload schema';
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.installment_plans (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  entity_id           uuid        REFERENCES public.entities(id)         ON DELETE CASCADE,
  name                text        NOT NULL,
  -- financing = imóvel/carro; consortium = consórcio/carta de crédito;
  -- loan = empréstimo; debt = dívida/parcelamento de imposto; other
  kind                text        NOT NULL DEFAULT 'financing'
                      CHECK (kind IN ('financing', 'consortium', 'loan', 'debt', 'other')),
  installment_amount  numeric(14,2) NOT NULL CHECK (installment_amount > 0),
  total_installments  integer     NOT NULL CHECK (total_installments BETWEEN 1 AND 600),
  paid_installments   integer     NOT NULL DEFAULT 0 CHECK (paid_installments >= 0),
  -- Data até a qual paid_installments já está contado. Transações depois
  -- dessa data que batem com match_text contam como parcelas pagas a mais.
  paid_through        date        NOT NULL DEFAULT CURRENT_DATE,
  -- Vencimento da 1ª parcela; as demais vencem mês a mês a partir dela.
  first_due_date      date        NOT NULL,
  -- Trecho da descrição no extrato (ex.: "CAIXA HABITACAO"). Vazio = sem
  -- detecção automática, só marcação manual.
  match_text          text,
  -- Saldo devedor informado pelo banco (valor para quitar hoje), opcional.
  outstanding_balance numeric(14,2),
  balance_as_of       date,
  -- Consórcio
  contemplated        boolean     NOT NULL DEFAULT false,
  credit_value        numeric(14,2),
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS installment_plans_user_id_idx   ON public.installment_plans (user_id);
CREATE INDEX IF NOT EXISTS installment_plans_entity_id_idx ON public.installment_plans (entity_id);

ALTER TABLE public.installment_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "installment_plans_select" ON public.installment_plans;
DROP POLICY IF EXISTS "installment_plans_insert" ON public.installment_plans;
DROP POLICY IF EXISTS "installment_plans_update" ON public.installment_plans;
DROP POLICY IF EXISTS "installment_plans_delete" ON public.installment_plans;

CREATE POLICY "installment_plans_select" ON public.installment_plans FOR SELECT
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_plans_insert" ON public.installment_plans FOR INSERT
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_plans_update" ON public.installment_plans FOR UPDATE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()))
    WITH CHECK (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));
CREATE POLICY "installment_plans_delete" ON public.installment_plans FOR DELETE
    USING (user_id = auth.uid() OR entity_id IN (SELECT public.my_entity_ids()));

NOTIFY pgrst, 'reload schema';
