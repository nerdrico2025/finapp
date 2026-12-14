import { describe, it, expect } from 'vitest'
import { detectTransfers, statementCoverage, type DetectionAccount, type DetectionExisting } from './transfer-detection'
import { previewTransferState, chooseDestination, checkedAfterTransferEdit, importActionOf } from './transfer-preview'

// Casos reais de 13/12/2026: extratos importados depois de outros já
// conciliados criaram pernas pendentes em contas que já tinham aquele dinheiro.

const BTG = 'acc-btg'
const SICREDI = 'acc-sicredi'
const MP = 'acc-mp'
const CLEAR = 'acc-clear'
const XP = 'acc-xp'

const accounts: DetectionAccount[] = [
  { id: BTG, name: 'BTG' },
  { id: SICREDI, name: 'Sicredi' },
  { id: MP, name: 'Mercado Pago' },
  { id: CLEAR, name: 'Clear' },
  { id: XP, name: 'XP' },
]

let n = 0
function tx(p: Partial<DetectionExisting> & Pick<DetectionExisting, 'accountId' | 'date' | 'amount' | 'type'>): DetectionExisting {
  return {
    id: `tx-${++n}`, description: 'x', transferPairId: null, isMirror: false,
    destinationAccountId: null, importHash: `h-${n}`, bankTransactionId: null, ...p,
  }
}

describe('statementCoverage', () => {
  it('conta com lançamentos de extrato antes e depois do dia cobre o dia; sem extrato não', () => {
    const existing = [
      tx({ accountId: BTG, date: '2026-10-05', amount: 10, type: 'expense' }),
      tx({ accountId: BTG, date: '2026-10-12', amount: 10, type: 'expense' }),
      tx({ accountId: SICREDI, date: '2026-10-05', amount: 10, type: 'expense' }),
      // perna pendente criada por outro extrato não conta como extrato da XP
      tx({ accountId: XP, date: '2026-10-01', amount: 10, type: 'transfer', importHash: null, isMirror: true, transferPairId: 'p' }),
      tx({ accountId: XP, date: '2026-10-20', amount: 10, type: 'transfer', importHash: null, isMirror: true, transferPairId: 'q' }),
    ]
    expect(statementCoverage(existing, CLEAR, '2026-10-08')).toEqual([BTG])
    expect(statementCoverage(existing, BTG, '2026-10-08')).toEqual([])
  })
})

describe('outra conta escolhida para Pix/TED do titular', () => {
  it('Clear: "TED recebida" com o BTG escolhido avisa e desmarca, porque o extrato do BTG já cobre o dia', () => {
    const existing = [
      tx({ accountId: BTG, date: '2026-10-07', amount: 428, type: 'expense' }),
      tx({ accountId: BTG, date: '2026-10-10', amount: 1000, type: 'income' }),
    ]
    const [det] = detectTransfers(
      [{ accountId: CLEAR, date: '2026-10-08', description: 'TED recebida de RAFAEL SIQUEIRA CRUZ', amount: 677.38, importHash: 'clear-1' }],
      accounts, existing,
    )
    expect(det.status).toBe('none')
    expect(det.coveredAccountIds).toEqual([BTG])

    const holder = previewTransferState(det, 'TED recebida de RAFAEL SIQUEIRA CRUZ', null, true)
    const chosen = chooseDestination(holder, BTG)
    expect(chosen.action).toEqual({ kind: 'createPair', counterpartAccountId: BTG })
    expect(chosen.coveredWarning).toBe(true)
    expect(checkedAfterTransferEdit({ checked: false }, holder, chosen)).toBe(false)

    // conta sem extrato (ex.: corretora sem importação): cria a perna normalmente
    const toXp = chooseDestination(holder, XP)
    expect(toXp.coveredWarning).toBeUndefined()
    expect(checkedAfterTransferEdit({ checked: false }, holder, toXp)).toBe(true)
  })

  it('Mercado Pago: "Pix recebido" de 31/10 usa a despesa que o Sicredi lançou em 03/11, em vez de criar outra saída', () => {
    const sicrediPix = tx({ accountId: SICREDI, date: '2026-11-03', amount: 1000, type: 'expense', description: 'PAGAMENTO PIX - Rafael Siqueira Cruz' })
    const existing = [
      tx({ accountId: SICREDI, date: '2026-10-30', amount: 50, type: 'expense' }),
      sicrediPix,
    ]
    const [det] = detectTransfers(
      [{ accountId: MP, date: '2026-10-31', description: 'Pix recebido RAFAEL SIQUEIRA CRUZ', amount: 1000, importHash: 'mp-1' }],
      accounts, existing,
    )
    // Sinal A continua exigindo a mesma data: nada é sugerido sozinho
    expect(det.status).toBe('none')
    expect(det.nearby?.map(c => c.kind === 'existing' && c.id)).toEqual([sicrediPix.id])

    const chosen = chooseDestination(previewTransferState(det, 'Pix recebido RAFAEL SIQUEIRA CRUZ', null, true), SICREDI)
    expect(importActionOf(chosen)).toEqual({ kind: 'convert', existingId: sicrediPix.id })
    expect(chosen.coveredWarning).toBe(false)
  })
})
