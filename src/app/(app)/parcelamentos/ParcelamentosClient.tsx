'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Pencil, Trash2, X, Check, Undo2, CreditCard, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import {
  createInstallmentPlan, updateInstallmentPlan, deleteInstallmentPlan, adjustPaidInstallments,
  type ParcelamentosData, type InstallmentPlanFormData,
} from '@/lib/actions/parcelamentos'
import {
  KIND_LABEL, KIND_ORDER, monthIndex,
  type InstallmentKind, type InstallmentPlanSummary, type ManualPlanRow,
} from '@/lib/parcelamentos/core'
import { InstallmentPlanForm } from './InstallmentPlanForm'
import { formatCurrency, formatDate } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function monthLabel(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]}/${String(y).slice(2)}`
}

type Modal =
  | { type: 'closed' }
  | { type: 'create' }
  | { type: 'edit'; plan: ManualPlanRow }
  | { type: 'delete'; plan: ManualPlanRow }

export function ParcelamentosClient({ data }: { data: ParcelamentosData }) {
  const router = useRouter()
  const [modal, setModal] = useState<Modal>({ type: 'closed' })
  const [busy, setBusy] = useState<string | null>(null)
  const [showFinished, setShowFinished] = useState(false)
  const manualById = new Map(data.manualPlans.map(p => [p.id, p]))

  const groups = KIND_ORDER
    .map(kind => ({ kind, plans: data.active.filter(p => p.kind === kind) }))
    .filter(g => g.plans.length > 0)

  function close() { setModal({ type: 'closed' }) }

  async function handleSubmit(form: InstallmentPlanFormData) {
    const res = modal.type === 'edit'
      ? await updateInstallmentPlan(modal.plan.id, form)
      : await createInstallmentPlan(form)
    if (!res.error) {
      toast.success(modal.type === 'edit' ? 'Parcelamento atualizado!' : 'Parcelamento cadastrado!')
      close()
      router.refresh()
    }
    return res
  }

  async function handleDelete() {
    if (modal.type !== 'delete') return
    setBusy(modal.plan.id)
    const res = await deleteInstallmentPlan(modal.plan.id)
    setBusy(null)
    if (res.error) { toast.error(res.error); return }
    toast.success('Parcelamento excluído!')
    close()
    router.refresh()
  }

  async function handleAdjust(id: string, delta: 1 | -1) {
    setBusy(id)
    const res = await adjustPaidInstallments(id, delta)
    setBusy(null)
    if (res.error) toast.error(res.error)
    else router.refresh()
  }

  const maxMonth = Math.max(1, ...data.upcoming.map(m => m.total))
  const currentIdx = monthIndex(data.today)

  return (
    <>
      <div className="space-y-6">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Parcelamentos</h1>
            <p className="mt-0.5 text-sm text-gray-500">Cartão, financiamentos, consórcios e dívidas</p>
          </div>
          <button
            onClick={() => setModal({ type: 'create' })}
            disabled={data.tableMissing}
            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-sm font-medium rounded-xl transition-colors"
          >
            <Plus className="w-4 h-4" />
            Novo parcelamento
          </button>
        </div>

        {data.tableMissing && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 text-sm text-amber-900">
            As compras parceladas do cartão já aparecem abaixo. Para cadastrar financiamentos, consórcios e dívidas,
            rode a migração <code className="font-mono text-xs">20261212001_installment_plans.sql</code> no Supabase.
          </div>
        )}

        {/* Números principais */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-gray-100 px-6 py-5">
            <p className="text-sm text-gray-500">Falta pagar</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">{formatCurrency(data.totalRemaining)}</p>
            <p className="mt-1 text-xs text-gray-400">
              {data.active.length === 1 ? '1 parcelamento em aberto' : `${data.active.length} parcelamentos em aberto`}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 px-6 py-5">
            <p className="text-sm text-gray-500">Próximo mês ({data.upcoming[1] ? monthLabel(data.upcoming[1].month) : ''})</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">{formatCurrency(data.nextMonthTotal)}</p>
            <p className="mt-1 text-xs text-gray-400">
              Este mês: {formatCurrency(data.upcoming[0]?.total ?? 0)}
            </p>
          </div>
        </div>

        {/* Próximos 6 meses */}
        {data.active.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">Próximos 6 meses</h2>
            <ul className="space-y-2">
              {data.upcoming.map(m => {
                const overdue = m.items.filter(i => i.overdue).length
                return (
                  <li key={m.month} className="flex items-center gap-3 text-sm">
                    <span className={cn('w-14 shrink-0', monthIndex(m.month + '-01') === currentIdx ? 'font-semibold text-gray-900' : 'text-gray-500')}>
                      {monthLabel(m.month)}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(m.total / maxMonth) * 100}%` }} />
                    </div>
                    <span className="w-28 text-right tabular-nums text-gray-900">{formatCurrency(m.total)}</span>
                    <span className="w-24 text-right text-xs text-gray-400">
                      {m.items.length} {m.items.length === 1 ? 'parcela' : 'parcelas'}
                    </span>
                    {overdue > 0 && (
                      <span className="text-xs text-amber-600" title="Venceram em meses anteriores e não aparecem como pagas">
                        {overdue} em atraso?
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {/* Lista por tipo */}
        {groups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-gray-400">
            <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-20" />
            <p className="text-sm">Nenhum parcelamento em aberto.</p>
            <p className="text-xs mt-1">Compras parceladas aparecem aqui quando a fatura do cartão é importada.</p>
          </div>
        ) : groups.map(g => (
          <PlanGroup
            key={g.kind}
            kind={g.kind}
            plans={g.plans}
            busy={busy}
            onEdit={id => { const p = manualById.get(id); if (p) setModal({ type: 'edit', plan: p }) }}
            onDelete={id => { const p = manualById.get(id); if (p) setModal({ type: 'delete', plan: p }) }}
            onAdjust={handleAdjust}
          />
        ))}

        {/* Quitados */}
        {data.recentlyFinished.length > 0 && (
          <div>
            <button
              onClick={() => setShowFinished(v => !v)}
              className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
            >
              <ChevronDown className={cn('w-4 h-4 transition-transform', showFinished && 'rotate-180')} />
              Quitados nos últimos 6 meses ({data.recentlyFinished.length})
            </button>
            {showFinished && (
              <ul className="mt-2 bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
                {data.recentlyFinished.map(p => (
                  <li key={p.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="text-gray-700 truncate">{p.name}</span>
                    <span className="text-xs text-gray-400 shrink-0 ml-3">
                      {p.total}x {formatCurrency(p.installmentAmount)} · última em {monthLabel(p.lastDue)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {(modal.type === 'create' || modal.type === 'edit') && (
        <ModalShell title={modal.type === 'edit' ? 'Editar parcelamento' : 'Novo parcelamento'} onClose={close}>
          <InstallmentPlanForm
            defaultValues={modal.type === 'edit' ? modal.plan : undefined}
            currentPaid={modal.type === 'edit' ? data.active.concat(data.recentlyFinished).find(p => p.id === modal.plan.id)?.paid : undefined}
            onSubmit={handleSubmit}
            onCancel={close}
          />
        </ModalShell>
      )}

      {modal.type === 'delete' && (
        <ModalShell title="Excluir parcelamento" onClose={close}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Excluir <span className="font-semibold text-gray-900">{modal.plan.name}</span>? As transações não são apagadas.
            </p>
            <div className="flex gap-3">
              <button onClick={close} className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
                Cancelar
              </button>
              <button
                onClick={handleDelete}
                disabled={busy === modal.plan.id}
                className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white text-sm font-medium rounded-lg"
              >
                {busy === modal.plan.id ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </>
  )
}

// ─── Grupo e linha ────────────────────────────────────────────────────────────

function PlanGroup({ kind, plans, busy, onEdit, onDelete, onAdjust }: {
  kind: InstallmentKind
  plans: InstallmentPlanSummary[]
  busy: string | null
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  onAdjust: (id: string, delta: 1 | -1) => void
}) {
  const total = plans.reduce((s, p) => s + p.remainingAmount, 0)
  return (
    <div className="bg-white rounded-2xl border border-gray-100">
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-50">
        <h2 className="text-sm font-semibold text-gray-900">{KIND_LABEL[kind]}</h2>
        <span className="text-sm text-gray-500">falta {formatCurrency(total)}</span>
      </div>
      <ul className="divide-y divide-gray-50">
        {plans.map(p => (
          <PlanRow key={p.id} plan={p} busy={busy === p.id} onEdit={onEdit} onDelete={onDelete} onAdjust={onAdjust} />
        ))}
      </ul>
    </div>
  )
}

function PlanRow({ plan: p, busy, onEdit, onDelete, onAdjust }: {
  plan: InstallmentPlanSummary
  busy: boolean
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  onAdjust: (id: string, delta: 1 | -1) => void
}) {
  const pct = Math.round((p.paid / p.total) * 100)
  const isCard = p.source === 'card'
  const details: string[] = []
  if (isCard && p.accountName) details.push(p.accountName)
  details.push(`${formatCurrency(p.installmentAmount)}/mês`)
  if (p.nextDue) details.push(isCard ? `próxima em ${monthLabel(p.nextDue)}` : `próxima ${formatDate(p.nextDue)}`)
  details.push(`última em ${monthLabel(p.lastDue)}`)

  return (
    <li className="px-5 py-4 group">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">
            {p.name}
            {p.kind === 'consortium' && (
              <span className={cn('ml-2 text-xs px-1.5 py-0.5 rounded-full font-medium', p.contemplated ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500')}>
                {p.contemplated ? 'Contemplado' : 'Não contemplado'}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-gray-400">{details.join(' · ')}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-semibold text-gray-900 tabular-nums">{formatCurrency(p.remainingAmount)}</p>
          <p className="text-xs text-gray-400">falta</p>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs text-gray-600 tabular-nums shrink-0">{p.paid} de {p.total} pagas</span>
      </div>

      {(p.outstandingBalance != null || p.creditValue != null || p.autoMatched > 0) && (
        <p className="mt-1.5 text-xs text-gray-400">
          {[
            p.outstandingBalance != null && `Para quitar: ${formatCurrency(p.outstandingBalance)}${p.balanceAsOf ? ` (em ${formatDate(p.balanceAsOf)})` : ''}`,
            p.creditValue != null && `Carta: ${formatCurrency(p.creditValue)}`,
            p.autoMatched > 0 && `${p.autoMatched} reconhecida${p.autoMatched > 1 ? 's' : ''} no extrato`,
          ].filter(Boolean).join(' · ')}
        </p>
      )}

      {!isCard && (
        <div className="mt-2 flex items-center gap-1">
          <button
            onClick={() => onAdjust(p.id, 1)}
            disabled={busy}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" /> Marcar parcela paga
          </button>
          <button
            onClick={() => onAdjust(p.id, -1)}
            disabled={busy || p.paid === 0}
            title="Desfazer uma parcela"
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <div className="ml-auto flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={() => onEdit(p.id)} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg">
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => onDelete(p.id)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

