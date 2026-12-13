'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Pencil, Trash2, X, Check, Undo2, CreditCard, ChevronDown, Search } from 'lucide-react'
import { toast } from 'sonner'
import {
  createInstallmentPlan, updateInstallmentPlan, deleteInstallmentPlan,
  markInstallmentsPaid, unmarkInstallmentPaid, dismissSuggestion,
  type ParcelamentosData, type InstallmentPlanFormData, type MarkPaidEntry,
} from '@/lib/actions/parcelamentos'
import {
  KIND_LABEL, KIND_ORDER, monthIndex, DEBT_GROUPS, GROUP_LABEL,
  type DebtGroup, type GroupTotals,
  type InstallmentKind, type InstallmentPlanSummary, type InstallmentItem, type ManualPlanRow,
} from '@/lib/parcelamentos/core'
import { InstallmentPlanForm } from './InstallmentPlanForm'
import { formatCurrency, formatDate } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function monthLabel(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]}/${String(y).slice(2)}`
}

const GROUP_COLOR: Record<DebtGroup, { dot: string; bar: string; text: string }> = {
  purchases: { dot: 'bg-emerald-500', bar: 'bg-emerald-500', text: 'text-emerald-700' },
  debts: { dot: 'bg-violet-500', bar: 'bg-violet-500', text: 'text-violet-700' },
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Compras x Financiamentos e dívidas, abaixo de um número principal. */
function GroupSplit({ values, notes }: { values: GroupTotals; notes: Record<DebtGroup, string> }) {
  return (
    <ul className="mt-3 space-y-1.5 border-t border-gray-50 pt-3">
      {DEBT_GROUPS.map(g => (
        <li key={g} className="flex items-center gap-2 text-sm">
          <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', GROUP_COLOR[g].dot)} />
          <span className="text-gray-600">{GROUP_LABEL[g]}</span>
          <span className="text-xs text-gray-400 truncate">{notes[g]}</span>
          <span className="ml-auto tabular-nums font-medium text-gray-900">{formatCurrency(values[g])}</span>
        </li>
      ))}
    </ul>
  )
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

  async function run(id: string, fn: () => Promise<{ error: string | null }>, ok?: string) {
    setBusy(id)
    const res = await fn()
    setBusy(null)
    if (res.error) { toast.error(res.error); return }
    if (ok) toast.success(ok)
    router.refresh()
  }

  const actions: PlanActions = {
    mark: (id, entries) => run(id, () => markInstallmentsPaid(id, entries),
      entries.length > 1 ? `${entries.length} parcelas marcadas como pagas` : `Parcela ${entries[0].number} paga`),
    unmark: (id, n) => run(id, () => unmarkInstallmentPaid(id, n), `Parcela ${n} voltou para pendente`),
    dismiss: (id, txId) => run(id, () => dismissSuggestion(id, txId)),
    edit: id => { const p = manualById.get(id); if (p) setModal({ type: 'edit', plan: p }) },
    remove: id => { const p = manualById.get(id); if (p) setModal({ type: 'delete', plan: p }) },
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

        {data.paymentsMissing && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 text-sm text-amber-900">
            Para marcar as parcelas uma a uma e confirmar as encontradas no extrato, rode a migração{' '}
            <code className="font-mono text-xs">20261213002_installment_payments.sql</code> no Supabase.
          </div>
        )}

        {/* Números principais */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-gray-100 px-6 py-5">
            <p className="text-sm text-gray-500">Falta pagar</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">{formatCurrency(data.totalRemaining)}</p>
            <GroupSplit
              values={data.remainingByGroup}
              notes={{
                purchases: plural(data.countByGroup.purchases, 'parcelamento', 'parcelamentos'),
                debts: plural(data.countByGroup.debts, 'parcelamento', 'parcelamentos'),
              }}
            />
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 px-6 py-5">
            <p className="text-sm text-gray-500">Próximo mês ({data.upcoming[1] ? monthLabel(data.upcoming[1].month) : ''})</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">{formatCurrency(data.nextMonthTotal)}</p>
            <GroupSplit
              values={data.upcoming[1]?.byGroup ?? { purchases: 0, debts: 0 }}
              notes={{
                purchases: `este mês ${formatCurrency(data.upcoming[0]?.byGroup.purchases ?? 0)}`,
                debts: `este mês ${formatCurrency(data.upcoming[0]?.byGroup.debts ?? 0)}`,
              }}
            />
          </div>
        </div>

        {/* Próximos 6 meses */}
        {data.active.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-gray-900">Próximos 6 meses</h2>
              <div className="flex items-center gap-4 text-xs text-gray-500">
                {DEBT_GROUPS.map(g => (
                  <span key={g} className="flex items-center gap-1.5">
                    <span className={cn('w-2.5 h-2.5 rounded-full', GROUP_COLOR[g].dot)} />
                    {GROUP_LABEL[g]}
                  </span>
                ))}
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-[11px] uppercase tracking-wide text-gray-400 mb-1">
              <span className="w-14 shrink-0" />
              <span className="flex-1" />
              <span className="w-24 text-right">Compras</span>
              <span className="w-24 text-right">Dívidas</span>
              <span className="w-28 text-right">Total</span>
            </div>
            <ul className="space-y-2">
              {data.upcoming.map(m => {
                const overdue = m.items.filter(i => i.overdue).length
                return (
                  <li key={m.month} className="flex items-center gap-3 text-sm" title={plural(m.items.length, 'parcela', 'parcelas')}>
                    <span className={cn('w-14 shrink-0', monthIndex(m.month + '-01') === currentIdx ? 'font-semibold text-gray-900' : 'text-gray-500')}>
                      {monthLabel(m.month)}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden flex">
                      {DEBT_GROUPS.map(g => (
                        <div key={g} className={cn('h-full', GROUP_COLOR[g].bar)} style={{ width: `${(m.byGroup[g] / maxMonth) * 100}%` }} />
                      ))}
                    </div>
                    <span className={cn('hidden sm:inline w-24 text-right tabular-nums text-xs', m.byGroup.purchases ? GROUP_COLOR.purchases.text : 'text-gray-300')}>
                      {formatCurrency(m.byGroup.purchases)}
                    </span>
                    <span className={cn('hidden sm:inline w-24 text-right tabular-nums text-xs', m.byGroup.debts ? GROUP_COLOR.debts.text : 'text-gray-300')}>
                      {formatCurrency(m.byGroup.debts)}
                    </span>
                    <span className="w-28 text-right tabular-nums text-gray-900 font-medium">{formatCurrency(m.total)}</span>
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
            actions={actions}
            today={data.today}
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

interface PlanActions {
  mark: (planId: string, entries: MarkPaidEntry[]) => void
  unmark: (planId: string, number: number) => void
  dismiss: (planId: string, transactionId: string) => void
  edit: (planId: string) => void
  remove: (planId: string) => void
}

function PlanGroup({ kind, plans, busy, actions, today }: {
  kind: InstallmentKind
  plans: InstallmentPlanSummary[]
  busy: string | null
  actions: PlanActions
  today: string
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
          <PlanRow key={p.id} plan={p} busy={busy === p.id} actions={actions} today={today} />
        ))}
      </ul>
    </div>
  )
}

function PlanRow({ plan: p, busy, actions, today }: {
  plan: InstallmentPlanSummary
  busy: boolean
  actions: PlanActions
  today: string
}) {
  const [open, setOpen] = useState(p.suggested > 0)
  const pct = Math.round((p.paid / p.total) * 100)
  const isCard = p.source === 'card'
  const overdue = p.installments.filter(i => i.status === 'overdue').length
  const next = p.installments.find(i => i.status === 'pending' || i.status === 'overdue')
  const details: string[] = []
  if (isCard && p.accountName) details.push(p.accountName)
  details.push(`${formatCurrency(p.installmentAmount)}/mês`)
  if (p.nextDue) details.push(isCard ? `próxima em ${monthLabel(p.nextDue)}` : `próxima ${formatDate(p.nextDue)}`)
  details.push(`última em ${monthLabel(p.lastDue)}`)

  return (
    <li className="group">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full text-left px-5 pt-4 pb-2 hover:bg-gray-50/60 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex items-start gap-2">
            <ChevronDown className={cn('w-4 h-4 mt-0.5 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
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
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-semibold text-gray-900 tabular-nums">{formatCurrency(p.remainingAmount)}</p>
            <p className="text-xs text-gray-400">falta</p>
          </div>
        </div>

        <div className="mt-2 ml-6 flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-xs text-gray-600 tabular-nums shrink-0">{p.paid} de {p.total} {isCard ? 'lançadas' : 'pagas'}</span>
        </div>

        {(p.outstandingBalance != null || p.creditValue != null) && (
          <p className="mt-1.5 ml-6 text-xs text-gray-400">
            {[
              p.outstandingBalance != null && `Para quitar: ${formatCurrency(p.outstandingBalance)}${p.balanceAsOf ? ` (em ${formatDate(p.balanceAsOf)})` : ''}`,
              p.creditValue != null && `Carta: ${formatCurrency(p.creditValue)}`,
            ].filter(Boolean).join(' · ')}
          </p>
        )}
      </button>

      {!isCard && (p.suggested > 0 || overdue > 0) && (
        <div className="px-5 ml-6 pb-1 flex flex-wrap gap-2">
          {p.suggested > 0 && (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 hover:bg-sky-100">
              <Search className="w-3 h-3" />
              {p.suggested === 1 ? '1 parcela encontrada no extrato' : `${p.suggested} parcelas encontradas no extrato`} · confirmar
            </button>
          )}
          {overdue > 0 && (
            <span className="inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
              {overdue === 1 ? '1 vencida sem pagamento' : `${overdue} vencidas sem pagamento`}
            </span>
          )}
        </div>
      )}

      {!isCard && (
        <div className="px-5 pb-3 pt-1 ml-6 flex items-center gap-1">
          {next && (
            <button
              onClick={() => actions.mark(p.id, [{ number: next.number }])}
              disabled={busy}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" /> Pagar parcela {next.number}
            </button>
          )}
          <button onClick={() => setOpen(v => !v)} className="px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-lg">
            {open ? 'Esconder parcelas' : 'Ver parcelas'}
          </button>
          <div className="ml-auto flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button onClick={() => actions.edit(p.id)} title="Editar" className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg">
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => actions.remove(p.id)} title="Excluir" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
      {isCard && <div className="pb-2" />}

      {open && <InstallmentList plan={p} busy={busy} actions={actions} today={today} />}
    </li>
  )
}

// ─── Lista de parcelas ───────────────────────────────────────────────────────

/** Acima disso, mostra só o entorno da próxima parcela até pedir "ver todas". */
const COMPACT_OVER = 24

function visibleItems(items: InstallmentItem[], all: boolean): InstallmentItem[] {
  if (all || items.length <= COMPACT_OVER) return items
  const firstOpen = items.findIndex(i => i.status !== 'paid')
  const start = firstOpen < 0 ? Math.max(0, items.length - 3) : Math.max(0, firstOpen - 2)
  const keep = new Set(items.slice(start, start + 12).map(i => i.number))
  for (const i of items) if (i.status === 'suggested' || i.status === 'overdue') keep.add(i.number)
  return items.filter(i => keep.has(i.number))
}

function InstallmentList({ plan: p, busy, actions, today }: {
  plan: InstallmentPlanSummary
  busy: boolean
  actions: PlanActions
  today: string
}) {
  const [all, setAll] = useState(false)
  const isCard = p.source === 'card'
  const suggestions = p.installments.filter(i => i.status === 'suggested' && i.transaction)
  const items = visibleItems(p.installments, all)
  const hidden = p.installments.length - items.length

  return (
    <div className="mx-5 mb-4 ml-11 rounded-xl border border-gray-100 overflow-hidden">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-sky-50 text-xs text-sky-900">
          <span>
            {suggestions.length === 1
              ? 'Achamos 1 pagamento no extrato que parece ser parcela. Confira e confirme.'
              : `Achamos ${suggestions.length} pagamentos no extrato que parecem ser parcelas. Confira e confirme.`}
          </span>
          {suggestions.length > 1 && (
            <button
              onClick={() => actions.mark(p.id, suggestions.map(i => ({ number: i.number, transactionId: i.transaction!.id })))}
              disabled={busy}
              className="px-2.5 py-1 font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg disabled:opacity-50"
            >
              Confirmar todas
            </button>
          )}
        </div>
      )}
      {isCard && (
        <p className="px-4 py-2 text-xs text-gray-400 bg-gray-50">Compra no cartão: as parcelas aparecem pagas quando entram na fatura importada.</p>
      )}
      <ul className="divide-y divide-gray-50">
        {items.map(it => (
          <InstallmentRow key={it.number} plan={p} item={it} busy={busy} actions={actions} today={today} />
        ))}
      </ul>
      {(hidden > 0 || all) && p.installments.length > COMPACT_OVER && (
        <button onClick={() => setAll(v => !v)} className="w-full px-4 py-2 text-xs font-medium text-gray-500 hover:bg-gray-50 border-t border-gray-50">
          {all ? 'Mostrar menos' : `Ver todas as ${p.installments.length} parcelas`}
        </button>
      )}
    </div>
  )
}

const STATUS_STYLE: Record<InstallmentItem['status'], { row: string; dot: string; label: string }> = {
  paid: { row: 'bg-emerald-50/40', dot: 'bg-emerald-500 border-emerald-500 text-white', label: 'Paga' },
  suggested: { row: 'bg-sky-50/50', dot: 'border-sky-400 text-sky-600', label: 'Encontrada no extrato' },
  overdue: { row: 'bg-amber-50/50', dot: 'border-amber-400 text-amber-600', label: 'Vencida' },
  pending: { row: '', dot: 'border-gray-300 text-gray-300', label: 'Pendente' },
}

function InstallmentRow({ plan: p, item: it, busy, actions, today }: {
  plan: InstallmentPlanSummary
  item: InstallmentItem
  busy: boolean
  actions: PlanActions
  today: string
}) {
  const isCard = p.source === 'card'
  const st = STATUS_STYLE[it.status]
  const label = isCard ? (it.status === 'paid' ? 'Lançada' : 'A lançar') : st.label

  let sub: string
  if (isCard) {
    sub = it.status === 'paid' ? `na fatura de ${monthLabel(it.dueDate)}` : `prevista para ${monthLabel(it.dueDate)}`
  } else if (it.status === 'paid') {
    sub = `paga em ${formatDate(it.paidAt ?? it.dueDate)}${it.transaction ? ` · extrato: ${it.transaction.description ?? ''}` : ''}`
  } else if (it.status === 'suggested' && it.transaction) {
    sub = `vence ${formatDate(it.dueDate)} · no extrato: ${it.transaction.description ?? ''}, ${formatDate(it.transaction.date)}, ${formatCurrency(Math.abs(it.transaction.amount))}`
  } else {
    sub = `vence ${formatDate(it.dueDate)}`
  }
  const isNextMonth = !isCard && it.status === 'pending' && monthIndex(it.dueDate) === monthIndex(today)

  return (
    <li className={cn('flex items-center gap-3 px-4 py-2.5', st.row)}>
      <span className={cn('w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center text-[10px] font-bold', st.dot)}>
        {it.status === 'paid' ? <Check className="w-3 h-3" strokeWidth={3} /> : it.status === 'overdue' ? '!' : it.status === 'suggested' ? '?' : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm', it.status === 'paid' ? 'text-gray-500' : 'text-gray-900 font-medium')}>
          Parcela {it.number}/{p.total}
          <span className={cn('ml-2 text-xs font-normal',
            it.status === 'paid' ? 'text-emerald-700' : it.status === 'overdue' ? 'text-amber-700' : it.status === 'suggested' ? 'text-sky-700' : 'text-gray-400')}>
            {label}{isNextMonth ? ' · este mês' : ''}
          </span>
        </p>
        <p className="text-xs text-gray-400 truncate" title={sub}>{sub}</p>
      </div>
      <span className={cn('text-sm tabular-nums shrink-0', it.status === 'paid' ? 'text-gray-400' : 'text-gray-900')}>
        {formatCurrency(it.amount)}
      </span>
      {!isCard && (
        <div className="shrink-0 flex items-center gap-1 w-[168px] justify-end">
          {it.status === 'paid' && (
            <button
              onClick={() => actions.unmark(p.id, it.number)}
              disabled={busy}
              title="Voltar para pendente"
              className="flex items-center gap-1 px-2 py-1 text-xs text-gray-400 hover:text-gray-700 hover:bg-white rounded-lg disabled:opacity-50"
            >
              <Undo2 className="w-3.5 h-3.5" /> Desfazer
            </button>
          )}
          {it.status === 'suggested' && it.transaction && (
            <>
              <button
                onClick={() => actions.dismiss(p.id, it.transaction!.id)}
                disabled={busy}
                title="Esse pagamento não é desta parcela"
                className="px-2 py-1 text-xs text-gray-500 hover:bg-white rounded-lg disabled:opacity-50"
              >
                Não é
              </button>
              <button
                onClick={() => actions.mark(p.id, [{ number: it.number, transactionId: it.transaction!.id }])}
                disabled={busy}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" /> Confirmar
              </button>
            </>
          )}
          {(it.status === 'pending' || it.status === 'overdue') && (
            <button
              onClick={() => actions.mark(p.id, [{ number: it.number }])}
              disabled={busy}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 bg-white hover:bg-emerald-50 rounded-lg disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" /> Marcar paga
            </button>
          )}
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

