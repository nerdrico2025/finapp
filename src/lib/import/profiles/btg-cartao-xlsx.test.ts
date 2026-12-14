import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import officeCrypto from 'officecrypto-tool'
import { detectBtgCardCsv, parseBtgCardCsv, btgCardPurchasesTotal } from './btg-cartao'
import { decryptXlsxAction } from '@/lib/actions/xlsx-decrypt'

/** Planilha com o layout da fatura BTG em .xlsx: datas como número de série
 *  com formato dd/mm e valores numéricos (o CSV traz "RR$ 32,99"). */
function invoiceWorkbook(): Buffer {
  const aoa: unknown[][] = [
    ['Fatura Cartão de Crédito', '', '', '', '', 'Outubro/2026', ''],
    [], [],
    ['Fatura Atual', '', '', '', 'Resumo', '', ''],
    ['Período de Compras', '', '28/08 até 01/10', '', 'Lançamentos Nacionais', '', 368.75],
    ['Vencimento', '', '05/10', '', 'Lançamentos internacionais', '', 0],
    [], ['Total de compras e despesas', '', '', 368.75, '', '', ''], [],
    ['Data', 'Descrição', '', 'Valor', 'Tipo de compra', 'Código de autorização', 'Final Cartão'],
    [46289, 'Objetiva', '', 32.99, 'Compra à vista', '2GOMD6', '8275'],
    [46289, 'Auto Posto', '', 50, 'Compra à vista', 'SHLXGY', '8275'],
    [46295, 'Fleury (1/2)', '', 285.76, 'Parcela sem juros', 'VWSQBJ', '8275'],
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  for (const r of [11, 12, 13]) ws[`A${r}`].z = 'dd/mm'
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Titular')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

function asCsv(buf: Buffer | Uint8Array): string {
  const wb = XLSX.read(buf, { type: 'buffer' })
  return XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]], { FS: ';' })
}

describe('fatura do cartão BTG em .xlsx', () => {
  it('convertida em CSV, é lida pelo mesmo perfil, com os mesmos ids do CSV', () => {
    const csv = asCsv(invoiceWorkbook())
    expect(detectBtgCardCsv(csv)).toBe(true)
    expect(btgCardPurchasesTotal(csv)).toBe(368.75)
    const rows = parseBtgCardCsv(csv)
    expect(rows.filter(r => r.error)).toEqual([])
    expect(rows.map(r => [r.date, r.amount])).toEqual([
      ['2026-09-24', -32.99], ['2026-09-24', -50], ['2026-09-30', -285.76],
    ])
    expect(rows[0].bankTransactionId).toBe('btg-cartao:8275:2GOMD6:1/1:3299')
  })
})

describe('decryptXlsxAction', () => {
  const plain = invoiceWorkbook()
  const locked = officeCrypto.encrypt(plain, { password: '12345678901' })
  const form = (buf: Buffer, password: string) => {
    const fd = new FormData()
    fd.append('file', new Blob([new Uint8Array(buf)]), 'fatura.xlsx')
    fd.append('password', password)
    return fd
  }

  it('o SheetJS não abre a planilha protegida', () => {
    expect(() => XLSX.read(locked, { type: 'buffer' })).toThrow(/password/i)
  })

  it('com a senha certa devolve a planilha aberta', async () => {
    const res = await decryptXlsxAction(form(locked, '12345678901'))
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(detectBtgCardCsv(asCsv(Buffer.from(res.base64, 'base64')))).toBe(true)
  })

  it('senha errada vira "Senha incorreta."', async () => {
    expect(await decryptXlsxAction(form(locked, '000'))).toEqual({ ok: false, error: 'Senha incorreta.' })
  })
})
