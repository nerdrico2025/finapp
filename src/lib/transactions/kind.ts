/**
 * Tipos de lançamento e o que cada um significa para o caixa da conta.
 *
 * - income / expense: receita e despesa, entram no resultado (Dashboard, DRE,
 *   Orçamentos, Fluxo de caixa, Previsão).
 * - transfer: entre contas próprias, fora do resultado.
 * - investment_out (Aplicação) / investment_in (Resgate): dinheiro que sai do
 *   caixa de uma conta para virar ativo (compra de ação/opção/ETF, aplicação
 *   em renda fixa, depósito de margem) ou volta dele (venda, resgate,
 *   devolução de margem). Mexem no saldo da conta como receita/despesa, mas
 *   não são ganho nem gasto: ficam fora do resultado. O resultado das
 *   operações vive em Investimentos → Operações.
 *
 * transactions.amount é sempre positivo; a direção vem do tipo.
 */

import type { TransactionType } from '@/types'

export const INVESTMENT_TYPES = ['investment_out', 'investment_in'] as const
export type InvestmentType = typeof INVESTMENT_TYPES[number]

/** Tipos que entram em receitas/despesas. */
export const RESULT_TYPES = ['income', 'expense'] as const

export function isInvestmentType(t: string | null | undefined): t is InvestmentType {
  return t === 'investment_out' || t === 'investment_in'
}

/** Entrada de dinheiro na conta do lançamento (para sinal e cor). */
export function isInflow(t: TransactionType | string): boolean {
  return t === 'income' || t === 'investment_in'
}

export const TRANSACTION_TYPE_LABEL: Record<TransactionType, string> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
  investment_out: 'Aplicação',
  investment_in: 'Resgate',
}

/** Tipo de investimento pela direção do valor (negativo = saiu do caixa). */
export function investmentTypeFor(signedAmount: number): InvestmentType {
  return signedAmount < 0 ? 'investment_out' : 'investment_in'
}
