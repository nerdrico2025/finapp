-- Tipos de lançamento de investimento — PARTE 2 de 2 (rodar depois da parte 1).
--
-- Saldo da conta: Resgate (investment_in) soma, Aplicação (investment_out)
-- subtrai — igual a receita/despesa. total_contributed (rentabilidade) não
-- muda: só olha income/expense.

CREATE OR REPLACE FUNCTION recalculate_account_balance(p_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.accounts
  SET balance = COALESCE(initial_balance, 0) + COALESCE((
    SELECT SUM(
      CASE
        WHEN t.is_mirror THEN 0
        WHEN t.type = 'income'         AND t.account_id             = p_account_id THEN  t.amount
        WHEN t.type = 'expense'        AND t.account_id             = p_account_id THEN -t.amount
        WHEN t.type = 'investment_in'  AND t.account_id             = p_account_id THEN  t.amount
        WHEN t.type = 'investment_out' AND t.account_id             = p_account_id THEN -t.amount
        WHEN t.type = 'transfer'       AND t.account_id             = p_account_id THEN -t.amount
        WHEN t.type = 'transfer'       AND t.destination_account_id = p_account_id THEN  COALESCE(t.transfer_amount, t.amount)
        ELSE 0
      END
    )
    FROM public.transactions t
    WHERE t.account_id = p_account_id
      OR t.destination_account_id = p_account_id
  ), 0)
  WHERE id = p_account_id;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- Conferência (opcional, se a coluna for enum): deve listar investment_out e investment_in.
-- SELECT unnest(enum_range(NULL::public.transaction_type));
