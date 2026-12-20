-- Encerramento de opções: alinha o CHECK de option_status com o código.
--
-- Em produção, trade_operations foi alterada fora das migrations (ver o comentário
-- em 20261030001) e o CHECK trade_operations_option_status_check não aceita o
-- status gravado pelo fluxo "Encerrar operação" (total ou parcial), que falha com
-- "violates check constraint trade_operations_option_status_check".
--
-- O código usa exatamente: open, closed (encerrada antes do vencimento),
-- exercised (exercida) e expired (virou pó). NULL continua valendo para Swing Trade.
--
-- NOT VALID: a regra vale para toda linha nova ou alterada, sem reprovar linhas
-- antigas que porventura tenham outro valor.

ALTER TABLE public.trade_operations DROP CONSTRAINT IF EXISTS trade_operations_option_status_check;
ALTER TABLE public.trade_operations
  ADD CONSTRAINT trade_operations_option_status_check
  CHECK (option_status IS NULL OR option_status IN ('open', 'closed', 'exercised', 'expired'))
  NOT VALID;

NOTIFY pgrst, 'reload schema';
