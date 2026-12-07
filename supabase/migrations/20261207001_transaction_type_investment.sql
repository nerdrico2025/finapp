-- Tipos de lançamento de investimento — PARTE 1 de 2 (rodar sozinha, antes da parte 2).
--
-- investment_out (Aplicação): dinheiro sai do caixa da conta para virar ativo
--   (compra de ação/opção/ETF, aplicação em renda fixa, depósito de margem).
-- investment_in (Resgate): dinheiro volta do ativo para o caixa (venda,
--   resgate, devolução de margem).
-- Mudam o saldo da conta, mas não são receita nem despesa: Dashboard, DRE,
-- Orçamentos, Fluxo de caixa e Previsão já filtram type IN ('income','expense').
--
-- Postgres não deixa usar um valor novo de enum na mesma transação em que ele
-- foi criado; por isso a função de saldo fica na parte 2.

-- Diagnóstico (opcional): como a coluna type está definida hoje.
-- SELECT data_type, udt_name FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'type';

DO $$
DECLARE
  v_udt text;
  v_con record;
BEGIN
  SELECT udt_name INTO v_udt
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'type';

  IF v_udt = 'transaction_type' THEN
    -- Coluna é o enum public.transaction_type.
    ALTER TYPE public.transaction_type ADD VALUE IF NOT EXISTS 'investment_out';
    ALTER TYPE public.transaction_type ADD VALUE IF NOT EXISTS 'investment_in';
  ELSE
    -- Coluna text com CHECK: troca qualquer CHECK que cite a coluna type.
    FOR v_con IN
      SELECT c.conname
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       WHERE c.conrelid = 'public.transactions'::regclass
         AND c.contype = 'c'
         AND a.attname = 'type'
    LOOP
      EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', v_con.conname);
    END LOOP;
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_type_check
      CHECK (type IN ('income', 'expense', 'transfer', 'investment_out', 'investment_in'));
  END IF;
END $$;
