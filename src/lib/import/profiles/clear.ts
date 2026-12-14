/**
 * Perfil do extrato da Conta Digital Clear (Banco XP) em PDF.
 *
 * Texto como sai do pdf-parse:
 *
 *   13/12/2026 21:53:19 Conta Digital Clear | Extrato
 *   Conta Digital Extrato
 *   Data da consulta: 13/12/2026 21:53:19
 *   FULANO DE TAL Banco XP S.A | Agência: 0001 | Conta: 12345678
 *   Documento: 000.000.000-00 De: 01/10/2026 Até: 13/12/2026
 *   Saldo disponível no final do período filtrado: R$ 0,00
 *   Data Descrição Valor Saldo
 *   27/10/26 às 07:28:47 Pix enviado para Fulano de Tal -R$ 106,97 R$ 0,00
 *   26/10/26 às 08:14:17 TED recebida de FULANO DE TAL R$ 106,97 R$ 106,97
 *   13/10/26 às 07:10:49 Transferência enviada para conta investimento -R$ 2.000,00 R$ 0,00
 *   Extrato simples para conferência, sujeito a atualizações.
 *
 *   - Uma linha por lançamento: data dd/mm/aa, "às" hh:mm:ss, descrição,
 *     valor com sinal antes do "R$" e saldo após o lançamento.
 *   - Do mais recente para o mais antigo.
 *   - Sem id do lançamento: o id sintético usa conta, data, hora, valor e
 *     saldo, que se repetem quando o mesmo período é exportado de novo.
 *   - Pix/TED de ou para o próprio titular (nome do cabeçalho) é
 *     transferência entre contas próprias. "Transferência enviada para conta
 *     investimento" leva o dinheiro para a conta de investimentos da Clear:
 *     Aplicação, não despesa.
 */

import type { ParsedRow } from '@/lib/actions/import'
import { tryParseAmount, toCents, AMOUNT_NOT_RECOGNIZED } from '@/lib/import/csv'
import { normalizeText } from '@/lib/import/transfer-detection'

export const CLEAR_ID_PREFIX = 'clear:'
export const CLEAR_PROFILE_NAME = 'Clear (conta digital)'

const ROW_RE = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})\s+às\s+(\d{2}:\d{2}(?::\d{2})?)\s+(.*?)\s+(-?\s*R\$\s*-?[\d.]+,\d{2})\s+(-?\s*R\$\s*-?[\d.]+,\d{2})\s*$/i
const HOLDER_RE = /^(.+?)\s+Banco XP S\.?A\.?\s*\|.*Conta:\s*(\d+)/i
const COUNTERPART_RE = /^(?:pix|ted|transfer[eê]ncia)\s+(?:enviad[oa]|recebid[oa])\s+(?:para|de)\s+(.+)$/i

export function detectClearPdf(text: string): boolean {
  const t = text ?? ''
  return /Conta Digital Clear/i.test(t) && /Banco XP/i.test(t) && /Data\s+Descri[cç][aã]o\s+Valor\s+Saldo/i.test(t)
}

function amountOf(cell: string): number | null {
  return tryParseAmount(cell.replace(/\s+/g, ''))
}

export function parseClearPdf(text: string): ParsedRow[] {
  const lines = (text ?? '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  let holder = ''
  let account = 'conta'
  for (const l of lines) {
    const h = l.match(HOLDER_RE)
    if (h) { holder = normalizeText(h[1]); account = h[2]; break }
  }

  const rows: ParsedRow[] = []
  for (const line of lines) {
    if (!/^\d{2}\/\d{2}\/\d{2,4}\s+às\s/i.test(line)) continue
    const m = line.match(ROW_RE)
    if (!m) {
      rows.push({ date: '', description: line, amount: 0, type: 'expense', raw: line, error: 'Linha do extrato Clear não reconhecida' })
      continue
    }
    const [, d, mo, y, time, rawDesc, valueCell, balanceCell] = m
    const date = `${y.length === 2 ? `20${y}` : y}-${mo}-${d}`
    const description = rawDesc.trim() || 'Lançamento Clear'
    const amount = amountOf(valueCell)
    const balance = amountOf(balanceCell)
    if (amount === null) {
      rows.push({ date, description, amount: 0, type: 'expense', raw: line, balance, error: `${AMOUNT_NOT_RECOGNIZED}: "${valueCell}" (${description})` })
      continue
    }
    const bankTransactionId = `${CLEAR_ID_PREFIX}${account}:${date}T${time}:${toCents(amount)}:${toCents(balance ?? 0)}`
    const counterpart = description.match(COUNTERPART_RE)?.[1]
    const own = !!holder && !!counterpart && normalizeText(counterpart) === holder
    const toInvestment = /conta (de )?investimento/i.test(description)
    rows.push({
      date,
      description,
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw: line,
      balance,
      bankTransactionId,
      hashSalt: bankTransactionId,
      ...(toInvestment ? { investment: true, noTransfer: true } : own ? { ownTransfer: true } : {}),
    })
  }
  return rows
}

/** "Saldo disponível no final do período filtrado", para conferência. */
export function clearClosingBalance(text: string): number | null {
  const m = (text ?? '').match(/Saldo dispon[ií]vel no final do per[ií]odo filtrado:\s*(-?\s*R\$\s*-?[\d.]+,\d{2})/i)
  return m ? amountOf(m[1]) : null
}
