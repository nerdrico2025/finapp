/**
 * Perfil do extrato de conta corrente do Santander em CSV.
 *
 *   Extrato de conta corrente
 *   Nome;<titular>
 *   Agência;3872
 *   Conta;01.012345.6
 *   Período do extrato;08/09/2026 a 06/12/2026
 *
 *   Lançamentos:
 *   Data;Descrição;Valor;Saldo
 *   23/10/2026;"Pix enviado
 *   Fulano de tal";-1461,42;0,00
 *
 *   - Separador ";", UTF-8 com BOM, decimal com vírgula e sinal no valor.
 *   - Descrição pode ter várias linhas dentro de aspas (tipo + favorecido,
 *     tarifa + mês de referência): as linhas são unidas com " - ".
 *   - Saldo após o lançamento; arquivo do mais recente para o mais antigo.
 *   - Não há id do lançamento: o id sintético usa agência/conta, data, valor e
 *     saldo após o lançamento, que juntos identificam o lançamento (dois Pix
 *     iguais no mesmo dia deixam saldos diferentes) e se repetem quando o
 *     mesmo período é exportado de novo.
 */

import type { ParsedRow } from '@/lib/actions/import'
import {
  normalizeDate, tryParseAmount, parseCsvRecords, normalizeCell, toCents, AMOUNT_NOT_RECOGNIZED,
} from '@/lib/import/csv'

export const SANTANDER_ID_PREFIX = 'santander:'

const HEADER = ['data', 'descricao', 'valor', 'saldo']

const nonEmpty = (rec: string[]) => rec.some(c => c.trim() !== '')

function headerIndex(records: string[][]): number {
  return records.findIndex(rec => {
    const cols = rec.map(normalizeCell)
    return cols.length === HEADER.length && HEADER.every((c, i) => cols[i] === c)
  })
}

/** Primeira linha "Extrato de conta corrente" e cabeçalho Data;Descrição;Valor;Saldo. */
export function detectSantanderCsv(content: string): boolean {
  const records = parseCsvRecords(content, ';').filter(nonEmpty)
  if (!records.length || normalizeCell(records[0][0]) !== 'extrato de conta corrente') return false
  return headerIndex(records) > 0
}

function metaValue(records: string[][], key: string): string {
  const rec = records.find(r => normalizeCell(r[0]) === key)
  return (rec?.[1] ?? '').trim()
}

export function parseSantanderCsv(content: string): ParsedRow[] {
  const records = parseCsvRecords(content, ';').filter(nonEmpty)
  const h = headerIndex(records)
  if (h < 0) return []
  const agencia = metaValue(records, 'agencia').replace(/\D/g, '')
  const conta = metaValue(records, 'conta').replace(/\D/g, '')
  const accountKey = [agencia, conta].filter(Boolean).join('-') || 'conta'

  return records.slice(h + 1).map((rec): ParsedRow => {
    const [rawDate = '', rawDesc = '', valueCell = '', balanceCell = ''] = rec
    const description = rawDesc.split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' - ')
    const raw = rec.join(';')
    const balance = tryParseAmount(balanceCell)
    const date = normalizeDate(rawDate)
    if (!date) {
      return { date: '', description, amount: 0, type: 'expense', raw, balance, error: `Data inválida: "${rawDate || '(vazio)'}"` }
    }
    const amount = tryParseAmount(valueCell)
    if (amount === null || !valueCell.trim()) {
      return { date, description, amount: 0, type: 'expense', raw, balance, error: `${AMOUNT_NOT_RECOGNIZED}: "${valueCell}" (${description})` }
    }
    const bankTransactionId = balance !== null && balanceCell.trim()
      ? `${SANTANDER_ID_PREFIX}${accountKey}:${date}:${toCents(amount)}:${toCents(balance)}`
      : undefined
    return {
      date,
      description: description || 'Lançamento Santander',
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw,
      balance,
      bankTransactionId,
      hashSalt: bankTransactionId,
      // "Remuneracao aplicacao automatica": rendimento da conta, nunca transferência.
      ...(amount > 0 && /remunera[cç][aã]o/i.test(description) ? { categoryHint: 'Rendimentos', noTransfer: true } : {}),
    }
  })
}
