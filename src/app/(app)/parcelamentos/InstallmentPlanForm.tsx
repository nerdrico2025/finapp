'use client'

import { useState } from 'react'
import { CurrencyInput } from '@/components/ui/CurrencyInput'
import { DateInput } from '@/components/ui/DateInput'
import { KIND_LABEL, type ManualKind, type ManualPlanRow } from '@/lib/parcelamentos/core'
import type { InstallmentPlanFormData } from '@/lib/actions/parcelamentos'

const KINDS: ManualKind[] = ['purchase', 'financing', 'consortium', 'loan', 'debt', 'other']

const input = 'w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500'
const label = 'block text-sm font-medium text-gray-700 mb-1'

export function InstallmentPlanForm({ defaultValues, currentPaid, onSubmit, onCancel }: {
  defaultValues?: ManualPlanRow
  /** Parcelas pagas contadas hoje (informadas + reconhecidas no extrato). */
  currentPaid?: number
  onSubmit: (d: InstallmentPlanFormData) => Promise<{ error: string | null }>
  onCancel: () => void
}) {
  const d = defaultValues
  const [name, setName] = useState(d?.name ?? '')
  const [kind, setKind] = useState<ManualKind>(d?.kind ?? 'financing')
  const [amount, setAmount] = useState(d ? String(d.installment_amount) : '')
  const [total, setTotal] = useState(d ? String(d.total_installments) : '')
  // Na edição parte do total contado hoje: ao salvar, esse número passa a
  // valer a partir de hoje (ver updateInstallmentPlan).
  const [paid, setPaid] = useState(d ? String(currentPaid ?? d.paid_installments) : '0')
  const [firstDue, setFirstDue] = useState(d?.first_due_date ?? '')
  const [matchText, setMatchText] = useState(d?.match_text ?? '')
  const [balance, setBalance] = useState(d?.outstanding_balance != null ? String(d.outstanding_balance) : '')
  const [contemplated, setContemplated] = useState(d?.contemplated ?? false)
  const [creditValue, setCreditValue] = useState(d?.credit_value != null ? String(d.credit_value) : '')
  const [notes, setNotes] = useState(d?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const res = await onSubmit({
      name,
      kind,
      installment_amount: Number(amount) || 0,
      total_installments: Number(total) || 0,
      paid_installments: Number(paid) || 0,
      first_due_date: firstDue,
      match_text: matchText,
      outstanding_balance: balance ? Number(balance) : null,
      contemplated,
      credit_value: creditValue ? Number(creditValue) : null,
      notes,
    })
    setSaving(false)
    if (res.error) setError(res.error)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={label}>Nome</label>
        <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Financiamento apartamento" />
      </div>

      <div>
        <label className={label}>Tipo</label>
        <select className={input} value={kind} onChange={e => setKind(e.target.value as ManualKind)}>
          {KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label}>Valor da parcela</label>
          <CurrencyInput value={amount} onChange={setAmount} />
        </div>
        <div>
          <label className={label}>1ª parcela vence em</label>
          <DateInput value={firstDue} onChange={setFirstDue} />
        </div>
        <div>
          <label className={label}>Total de parcelas</label>
          <input type="number" min={1} max={600} className={input} value={total} onChange={e => setTotal(e.target.value)} />
        </div>
        <div>
          <label className={label}>Já pagas</label>
          <input type="number" min={0} className={input} value={paid} onChange={e => setPaid(e.target.value)} />
        </div>
      </div>

      <div>
        <label className={label}>Como aparece no extrato <span className="font-normal text-gray-400">(opcional)</span></label>
        <input className={input} value={matchText} onChange={e => setMatchText(e.target.value)} placeholder="Ex.: CAIXA HABITACAO" />
        <p className="mt-1 text-xs text-gray-400">
          Quando uma despesa com esse texto e valor parecido for lançada, a parcela conta como paga sozinha.
        </p>
      </div>

      {kind === 'consortium' && (
        <div className="grid grid-cols-2 gap-3 items-end">
          <div>
            <label className={label}>Valor da carta</label>
            <CurrencyInput value={creditValue} onChange={setCreditValue} />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 pb-2.5">
            <input type="checkbox" checked={contemplated} onChange={e => setContemplated(e.target.checked)} className="rounded border-gray-300" />
            Já fui contemplado
          </label>
        </div>
      )}

      <div>
        <label className={label}>Saldo devedor informado pelo banco <span className="font-normal text-gray-400">(opcional)</span></label>
        <CurrencyInput value={balance} onChange={setBalance} />
        <p className="mt-1 text-xs text-gray-400">Quanto custa quitar hoje. Útil em financiamento, onde a parcela muda.</p>
      </div>

      <div>
        <label className={label}>Observações <span className="font-normal text-gray-400">(opcional)</span></label>
        <input className={input} value={notes} onChange={e => setNotes(e.target.value)} />
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      <div className="flex gap-3 pt-1">
        <button type="button" onClick={onCancel} className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
          Cancelar
        </button>
        <button type="submit" disabled={saving} className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-sm font-medium rounded-lg">
          {saving ? 'Salvando...' : d ? 'Salvar alterações' : 'Cadastrar'}
        </button>
      </div>
    </form>
  )
}
