'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Pencil, Trash2, X, PieChart, Wallet, AlertTriangle, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import {
  createBudget, updateBudget, deleteBudget, setMonthlyIncome,
  type BudgetFormData, type BudgetPageData,
} from '@/lib/actions/budgets'
import type { BudgetRow, BudgetStatus, NatureGroup, UnbudgetedRow } from '@/lib/budgets/core'
import { CATEGORY_NATURES } from '@/lib/constants/category-nature'
import { BudgetForm } from '@/components/forms/BudgetForm'
import { CurrencyInput } from '@/components/ui/CurrencyInput'
import { formatCurrency } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'
import type { Category } from '@/types'

const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

type Modal =
  | { type: 'closed' }
  | { type: 'create'; prefill?: Partial<BudgetFormData> }
  | { type: 'edit'; row: BudgetRow }
  | { type: 'delete'; row: BudgetRow }
  | { type: 'income' }

interface Props {
  data: BudgetPageData
  categories: Category[]
}

function pct(v: number | null, digits = 0): string {
  if (v == null || !isFinite(v)) return '—'
  return `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`
}

const NATURE_META = new Map<string | null, { label: string; target: number | null; color: string }>([
  ...CATEGORY_NATURES.map(n => [n.value, { label: n.label, target: n.target, color: n.color }] as const),
  [null, { label: 'Sem grupo', target: null, color: '#9ca3af' }],
])

export function BudgetsClient({ data, categories }: Props) {
  const [modal, setModal] = useState<Modal>({ type: 'closed' })
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const router = useRouter()
  const close = () => setModal({ type: 'closed' })

  function refresh() {
    router.refresh()
    close()
  }

  async function handleCreate(form: BudgetFormData) {
    const result = await createBudget(form)
    if (!result.error) { toast.success('Orçamento criado!'); refresh() }
    return result
  }

  async function handleUpdate(form: BudgetFormData) {
    if (modal.type !== 'edit') return { error: 'Erro interno' }
    const result = await updateBudget(modal.row.id, form)
    if (!result.error) { toast.success('Orçamento atualizado!'); refresh() }
    return result
  }

  async function handleDelete() {
    if (modal.type !== 'delete') return
    setDeleting(true)
    setDeleteError(null)
    const result = await deleteBudget(modal.row.id)
    setDeleting(false)
    if (result.error) setDeleteError(result.error)
    else { toast.success('Orçamento excluído!'); refresh() }
  }

  const budgetedIds = new Set(data.rows.map(r => r.category_id))
  const availableCategories = categories.filter(c => !budgetedIds.has(c.id))
  const editCategories = modal.type === 'edit'
    ? categories.filter(c => !budgetedIds.has(c.id) || c.id === modal.row.category_id)
    : []
  const monthLabel = MONTHS[data.month.month - 1]

  return (
    <>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Orçamentos</h1>
            <p className="mt-0.5 text-sm text-gray-500">Quanto você planeja gastar por mês em cada categoria</p>
          </div>
          <button
            onClick={() => setModal({ type: 'create' })}
            disabled={availableCategories.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-colors shrink-0"
            title={availableCategories.length === 0 ? 'Todas as categorias já têm orçamento' : undefined}
          >
            <Plus className="w-4 h-4" />
            Novo orçamento
          </button>
        </div>

        {/* Plano: receita × orçado */}
        <PlanSummary data={data} onEditIncome={() => setModal({ type: 'income' })} />

        {data.rows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center">
            <PieChart className="w-10 h-10 mx-auto mb-3 text-gray-200" />
            <p className="text-sm font-medium text-gray-500">Nenhum orçamento ainda.</p>
            <p className="text-xs text-gray-400 mt-1">
              Comece pelas categorias onde você mais gasta. Elas aparecem logo abaixo, com um valor sugerido.
            </p>
            <button
              onClick={() => setModal({ type: 'create' })}
              className="mt-4 text-sm text-emerald-600 hover:text-emerald-700 font-medium"
            >
              Criar primeiro orçamento
            </button>
          </div>
        ) : (
          <>
            <MonthStrip data={data} monthLabel={monthLabel} />
            <BudgetTable
              groups={data.groups}
              monthLabel={monthLabel}
              hasIncome={data.income != null}
              onEdit={row => setModal({ type: 'edit', row })}
              onDelete={row => { setDeleteError(null); setModal({ type: 'delete', row }) }}
            />
          </>
        )}

        {data.unbudgeted.length > 0 && (
          <Unbudgeted
            rows={data.unbudgeted}
            monthLabel={monthLabel}
            budgetedIds={budgetedIds}
            onCreate={row => setModal({
              type: 'create',
              prefill: { category_id: row.category_id ?? '', amount: row.suggested || undefined },
            })}
          />
        )}
      </div>

      {modal.type === 'create' && (
        <ModalShell title="Novo orçamento" onClose={close}>
          <BudgetForm
            categories={availableCategories}
            isCreate
            defaultValues={modal.prefill}
            income={data.income}
            onSubmit={handleCreate}
            onCancel={close}
            submitLabel="Criar orçamento"
          />
        </ModalShell>
      )}

      {modal.type === 'edit' && (
        <ModalShell title="Editar orçamento" onClose={close}>
          <BudgetForm
            categories={editCategories}
            defaultValues={{ category_id: modal.row.category_id, name: modal.row.name, amount: modal.row.amount }}
            income={data.income}
            onSubmit={handleUpdate}
            onCancel={close}
            submitLabel="Salvar alterações"
          />
        </ModalShell>
      )}

      {modal.type === 'income' && (
        <ModalShell title="Sua receita mensal" onClose={close}>
          <IncomeForm data={data} onDone={refresh} onCancel={close} />
        </ModalShell>
      )}

      {modal.type === 'delete' && (
        <ModalShell title="Excluir orçamento" onClose={close}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Excluir o orçamento <span className="font-semibold text-gray-900">{modal.row.name}</span>?
              Seus gastos não são apagados.
            </p>
            {deleteError && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                <p className="text-sm text-red-700">{deleteError}</p>
              </div>
            )}
            <div className="flex gap-3">
              <button onClick={close} className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
                Cancelar
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white text-sm font-medium rounded-lg"
              >
                {deleting ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </>
  )
}

// ─── Resumo do plano ──────────────────────────────────────────────────────────

function PlanSummary({ data, onEditIncome }: { data: BudgetPageData; onEditIncome: () => void }) {
  const { income, totalBudget, unplanned } = data
  const over = unplanned != null && unplanned < 0
  const base = income != null ? Math.max(income, totalBudget) : totalBudget

  return (
    <section className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-gray-100">
        {/* Receita */}
        <div className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Receita mensal</p>
          {income != null ? (
            <>
              <div className="mt-1 flex items-center gap-2">
                <p className="text-2xl font-bold tabular-nums text-gray-900">{formatCurrency(income)}</p>
                <button onClick={onEditIncome} className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg" aria-label="Editar receita">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="mt-0.5 text-xs text-gray-400">Recebido em média: {formatCurrency(data.avgIncome3)}/mês</p>
            </>
          ) : (
            <>
              <button
                onClick={onEditIncome}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-sm font-medium hover:bg-emerald-100"
              >
                <Wallet className="w-4 h-4" /> Informar receita
              </button>
              <p className="mt-1.5 text-xs text-gray-400">Base para o % de cada orçamento</p>
            </>
          )}
        </div>

        {/* Orçado */}
        <div className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Total orçado</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{formatCurrency(totalBudget)}</p>
          <p className="mt-0.5 text-xs text-gray-400">
            {income != null ? `${pct(data.shareOfIncome)} da receita` : `${data.rows.length} ${data.rows.length === 1 ? 'categoria' : 'categorias'}`}
          </p>
        </div>

        {/* Livre */}
        <div className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
            {over ? 'Orçado passa da receita em' : 'Livre para poupar ou investir'}
          </p>
          <p className={cn('mt-1 text-2xl font-bold tabular-nums', over ? 'text-red-600' : 'text-emerald-600')}>
            {unplanned != null ? formatCurrency(Math.abs(unplanned)) : '—'}
          </p>
          <p className="mt-0.5 text-xs text-gray-400">
            {unplanned != null && income ? `${pct(Math.abs(unplanned) / income)} da receita` : 'Informe a receita para ver'}
          </p>
        </div>
      </div>

      {/* Barra: como a receita está dividida */}
      {totalBudget > 0 && base > 0 && (
        <div className="px-5 pb-5">
          <div className="flex h-3 rounded-full overflow-hidden bg-gray-100">
            {data.groups.map(g => (
              <div
                key={g.nature ?? 'none'}
                className="h-full"
                style={{ width: `${(g.amount / base) * 100}%`, backgroundColor: NATURE_META.get(g.nature)?.color }}
                title={`${NATURE_META.get(g.nature)?.label}: ${formatCurrency(g.amount)}`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            {data.groups.map(g => {
              const meta = NATURE_META.get(g.nature)!
              return (
                <span key={g.nature ?? 'none'} className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                  {meta.label} <strong className="text-gray-700 tabular-nums">{income != null ? pct(g.shareOfIncome) : formatCurrency(g.amount)}</strong>
                  {income != null && meta.target != null && <span className="text-gray-400">(ideal até {pct(meta.target)})</span>}
                </span>
              )
            })}
            {income != null && !over && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-gray-200" /> Livre <strong className="text-gray-700 tabular-nums">{pct((unplanned ?? 0) / income)}</strong>
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

// ─── Faixa do mês atual ───────────────────────────────────────────────────────

function MonthStrip({ data, monthLabel }: { data: BudgetPageData; monthLabel: string }) {
  const { totalSpentMonth, totalBudget, counts, month } = data
  const usedPct = totalBudget > 0 ? Math.min(100, (totalSpentMonth / totalBudget) * 100) : 0
  const dayPct = (month.day / month.days) * 100

  return (
    <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-gray-600">
          Em {monthLabel}, até hoje: gasto <strong className="text-gray-900 tabular-nums">{formatCurrency(totalSpentMonth)}</strong> de {formatCurrency(totalBudget)}
        </p>
        <p className="text-xs text-gray-400">Dia {month.day} de {month.days}</p>
      </div>
      <div className="relative h-2.5 rounded-full bg-gray-100">
        <div
          className={cn('h-2.5 rounded-full', totalSpentMonth > totalBudget ? 'bg-red-500' : usedPct > dayPct + 5 ? 'bg-amber-400' : 'bg-emerald-500')}
          style={{ width: `${usedPct}%` }}
        />
        <div className="absolute -top-1 h-[18px] w-0.5 bg-gray-700" style={{ left: `${dayPct}%` }} title="Hoje" />
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        <StatusPill status="ok" label={`${counts.ok} dentro`} />
        {counts.attention > 0 && <StatusPill status="attention" label={`${counts.attention} perto do limite`} />}
        {counts.over > 0 && <StatusPill status="over" label={`${counts.over} fora do orçamento`} />}
        {data.unbudgetedMonth > 0 && (
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600">
            {formatCurrency(data.unbudgetedMonth)} gastos sem orçamento
          </span>
        )}
      </div>
    </section>
  )
}

const STATUS_STYLE: Record<BudgetStatus, { pill: string; bar: string; label: string }> = {
  ok:        { pill: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500', label: 'Dentro' },
  attention: { pill: 'bg-amber-50 text-amber-700',     bar: 'bg-amber-400',   label: 'Perto do limite' },
  over:      { pill: 'bg-red-50 text-red-700',         bar: 'bg-red-500',     label: 'Fora' },
}

function StatusPill({ status, label }: { status: BudgetStatus; label?: string }) {
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap', STATUS_STYLE[status].pill)}>
      {label ?? STATUS_STYLE[status].label}
    </span>
  )
}

// ─── Lista ────────────────────────────────────────────────────────────────────

function BudgetTable({ groups, monthLabel, hasIncome, onEdit, onDelete }: {
  groups: NatureGroup[]
  monthLabel: string
  hasIncome: boolean
  onEdit: (r: BudgetRow) => void
  onDelete: (r: BudgetRow) => void
}) {
  const showGroups = groups.length > 1 || groups[0]?.nature != null
  return (
    <section className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-medium text-gray-400 border-b border-gray-100">
              <th className="px-5 py-3">Categoria</th>
              <th className="px-3 py-3 text-right">Orçado</th>
              {hasIncome && <th className="px-3 py-3 text-right hidden md:table-cell">% receita</th>}
              <th className="px-3 py-3 min-w-[180px]">Gasto em {monthLabel}</th>
              <th className="px-3 py-3 text-right hidden lg:table-cell" title="Média dos 3 meses anteriores">Média 3 meses</th>
              <th className="px-3 py-3">Situação</th>
              <th className="px-3 py-3 w-20"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          {groups.map(g => {
            const meta = NATURE_META.get(g.nature)!
            return (
              <tbody key={g.nature ?? 'none'} className="divide-y divide-gray-50">
                {showGroups && (
                  <tr className="bg-gray-50/70">
                    <td className="px-5 py-2 text-xs font-semibold text-gray-600" colSpan={1}>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-xs font-semibold text-gray-600 tabular-nums">{formatCurrency(g.amount)}</td>
                    {hasIncome && (
                      <td className="px-3 py-2 text-right text-xs text-gray-500 tabular-nums hidden md:table-cell">
                        {pct(g.shareOfIncome)}
                        {meta.target != null && (
                          <span className={cn('ml-1', g.shareOfIncome != null && g.shareOfIncome > meta.target ? 'text-amber-600' : 'text-gray-400')}>
                            / {pct(meta.target)}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 text-xs text-gray-500 tabular-nums">{formatCurrency(g.spentMonth)}</td>
                    <td className="hidden lg:table-cell" />
                    <td colSpan={2} />
                  </tr>
                )}
                {g.rows.map(r => (
                  <BudgetLine key={r.id} row={r} hasIncome={hasIncome} onEdit={() => onEdit(r)} onDelete={() => onDelete(r)} />
                ))}
              </tbody>
            )
          })}
        </table>
      </div>
    </section>
  )
}

function BudgetLine({ row, hasIncome, onEdit, onDelete }: {
  row: BudgetRow
  hasIncome: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const style = STATUS_STYLE[row.status]
  const left = row.amount - row.spentMonth
  return (
    <tr className="hover:bg-gray-50/60">
      <td className="px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span
            className="w-8 h-8 rounded-lg flex items-center justify-center text-sm shrink-0"
            style={{ backgroundColor: row.color ? `${row.color}18` : '#f3f4f6' }}
          >
            {row.icon ?? <PieChart className="w-3.5 h-3.5 text-gray-400" />}
          </span>
          <div className="min-w-0">
            <p className="font-medium text-gray-900 truncate">{row.name}</p>
            {row.categoryName && row.categoryName !== row.name && (
              <p className="text-xs text-gray-400 truncate">{row.categoryName}</p>
            )}
          </div>
        </div>
      </td>
      <td className="px-3 py-3 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">{formatCurrency(row.amount)}</td>
      {hasIncome && <td className="px-3 py-3 text-right text-gray-500 tabular-nums hidden md:table-cell">{pct(row.shareOfIncome, 1)}</td>}
      <td className="px-3 py-3">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="tabular-nums text-gray-700">{formatCurrency(row.spentMonth)}</span>
          <span className={cn('tabular-nums', left < 0 ? 'text-red-600' : 'text-gray-400')}>
            {left < 0 ? `passou ${formatCurrency(-left)}` : `resta ${formatCurrency(left)}`}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-gray-100">
          <div className={cn('h-1.5 rounded-full', style.bar)} style={{ width: `${Math.min(100, row.usedPct * 100)}%` }} />
        </div>
      </td>
      <td className="px-3 py-3 text-right tabular-nums hidden lg:table-cell whitespace-nowrap">
        <span className={row.avgAbove ? 'text-amber-600' : 'text-gray-500'} title={row.avgAbove ? 'Sua média recente passa do orçado' : undefined}>
          {row.avgAbove && <TrendingUp className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />}
          {formatCurrency(row.avg3)}
        </span>
      </td>
      <td className="px-3 py-3"><StatusPill status={row.status} /></td>
      <td className="px-3 py-3">
        <div className="flex justify-end gap-1">
          <button onClick={onEdit} className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg" aria-label={`Editar ${row.name}`}>
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={onDelete} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg" aria-label={`Excluir ${row.name}`}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  )
}

// ─── Gastos sem orçamento ─────────────────────────────────────────────────────

function Unbudgeted({ rows, monthLabel, budgetedIds, onCreate }: {
  rows: UnbudgetedRow[]
  monthLabel: string
  budgetedIds: Set<string>
  onCreate: (r: UnbudgetedRow) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? rows : rows.slice(0, 6)
  return (
    <section className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="px-5 pt-5 pb-3 flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Gastos sem orçamento</h2>
          <p className="text-xs text-gray-500">Categorias com gasto que nenhum orçamento cobre. O valor sugerido vem da sua média dos últimos 3 meses (ou do mês atual, se for maior).</p>
        </div>
      </div>
      <ul className="divide-y divide-gray-50">
        {shown.map(r => (
          <li key={r.category_id ?? 'none'} className="px-5 py-3 flex items-center gap-3">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center text-sm shrink-0"
              style={{ backgroundColor: r.color ? `${r.color}18` : '#f3f4f6' }}
            >
              {r.icon ?? <PieChart className="w-3.5 h-3.5 text-gray-400" />}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{r.name}</p>
              <p className="text-xs text-gray-400 tabular-nums">
                {monthLabel}: {formatCurrency(r.spentMonth)} · média: {formatCurrency(r.avg3)}/mês
              </p>
            </div>
            {r.category_id && !budgetedIds.has(r.category_id) ? (
              <button
                onClick={() => onCreate(r)}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 text-xs font-medium hover:bg-emerald-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {r.suggested > 0 ? `Orçar ${formatCurrency(r.suggested)}` : 'Orçar'}
              </button>
            ) : (
              <span className="shrink-0 text-xs text-gray-400">{r.category_id ? '' : 'Categorize em Transações'}</span>
            )}
          </li>
        ))}
      </ul>
      {rows.length > 6 && (
        <button onClick={() => setExpanded(v => !v)} className="w-full py-3 text-xs font-medium text-gray-500 hover:text-gray-700 border-t border-gray-50">
          {expanded ? 'Mostrar menos' : `Ver todas (${rows.length})`}
        </button>
      )}
    </section>
  )
}

// ─── Receita ──────────────────────────────────────────────────────────────────

function IncomeForm({ data, onDone, onCancel }: { data: BudgetPageData; onDone: () => void; onCancel: () => void }) {
  const [value, setValue] = useState(data.income != null ? String(data.income) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(v: number | null) {
    setSaving(true)
    setError(null)
    const res = await setMonthlyIncome(v)
    setSaving(false)
    if (res.error) setError(res.error)
    else { toast.success(v == null ? 'Receita removida' : 'Receita salva!'); onDone() }
  }

  const suggestions = [
    { label: 'Média recebida (3 meses)', value: data.avgIncome3 },
    { label: 'Receitas fixas cadastradas', value: data.fixedIncome },
  ].filter(s => s.value > 0)

  return (
    <form onSubmit={e => { e.preventDefault(); save(value ? Number(value) : null) }} className="space-y-4">
      <p className="text-sm text-gray-500">
        Quanto entra por mês, em média. É a base para saber quanto cada orçamento pesa e quanto sobra.
      </p>
      {!data.incomeSupported && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-800">
          Para salvar a receita, rode antes a migração 20261213001_compras_e_receita.sql no Supabase.
        </div>
      )}
      <CurrencyInput value={value} onChange={setValue} />
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map(s => (
            <button
              key={s.label}
              type="button"
              onClick={() => setValue(String(Math.round(s.value * 100) / 100))}
              className="text-left px-3 py-2 rounded-lg border border-gray-200 hover:border-emerald-300 hover:bg-emerald-50"
            >
              <span className="block text-[11px] text-gray-400">{s.label}</span>
              <span className="block text-sm font-medium text-gray-800 tabular-nums">{formatCurrency(s.value)}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-3 pt-1">
        {data.income != null ? (
          <button type="button" onClick={() => save(null)} disabled={saving} className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
            Remover
          </button>
        ) : (
          <button type="button" onClick={onCancel} className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
            Cancelar
          </button>
        )}
        <button type="submit" disabled={saving || !value} className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-sm font-medium rounded-lg">
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </form>
  )
}

// ─── Modal ────────────────────────────────────────────────────────────────────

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
