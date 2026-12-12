import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import { MonthNavigator } from '@/components/ui/MonthNavigator'
import { formatCurrency } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'
import { changePct, monthName, type HealthLevel, type NatureSplit } from '@/lib/dashboard/meu-mes'
import { CATEGORY_NATURES } from '@/lib/constants/category-nature'
import type { MeuMesData } from '@/lib/actions/meu-mes'
import type { UpcomingAlert } from '@/lib/actions/billAlerts'

const HEALTH_STYLE: Record<HealthLevel, { box: string; tag: string; label: string }> = {
  good:      { box: 'bg-emerald-50 border-emerald-200', tag: 'text-emerald-800', label: 'Saúde: boa' },
  attention: { box: 'bg-amber-50 border-amber-200',     tag: 'text-amber-800',   label: 'Saúde: atenção' },
  alert:     { box: 'bg-red-50 border-red-200',         tag: 'text-red-800',     label: 'Saúde: alerta' },
  unknown:   { box: 'bg-gray-50 border-gray-200',       tag: 'text-gray-600',    label: 'Saúde financeira' },
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function shortMoney(v: number) {
  return formatCurrency(Math.round(v)).replace(/,00$/, '')
}

export function MeuMes({
  data, month, year, upcoming, extra,
}: {
  data: MeuMesData
  month: number
  year: number
  upcoming: UpcomingAlert[]
  extra?: ReactNode
}) {
  const { current, comparison, average, health } = data
  const hs = HEALTH_STYLE[health.level]
  const topExpenses = data.expensesByCategory.filter(c => c.id !== null).slice(0, 5)
  const maxExpense = topExpenses[0]?.amount ?? 0
  const topIncome = data.incomeByCategory.slice(0, 4)
  const txLink = `/transactions?month=${month}&year=${year}`

  return (
    <div className="space-y-5">
      {/* ── Cabeçalho ─────────────────────────────────────────────────────── */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="text-sm text-gray-500">
            {capitalize(monthName(month))} de {year}
            {data.isCurrentMonth && ` · até dia ${parseInt(data.today.slice(8, 10), 10)}`}
          </p>
          <h1 className="text-2xl font-semibold text-gray-900">Meu mês</h1>
        </div>
        <div className="flex items-center gap-3">
          {!data.isCurrentMonth && (
            <Link href="/dashboard" className="text-sm font-medium text-emerald-700 hover:text-emerald-800">
              Voltar para o mês atual
            </Link>
          )}
          <MonthNavigator month={month} year={year} basePath="/dashboard" highlightPast />
        </div>
      </div>

      {/* ── Saúde ─────────────────────────────────────────────────────────── */}
      <section aria-label="Saúde financeira" className={cn('rounded-2xl border px-5 py-4 flex flex-wrap items-center gap-4', hs.box)}>
        <div className="flex-1 min-w-[240px]">
          <p className={cn('text-xs font-semibold uppercase tracking-wide', hs.tag)}>{hs.label}</p>
          <p className="mt-1 text-lg font-semibold text-gray-900">{health.headline}</p>
          {average.months > 0 && (
            <p className="mt-0.5 text-xs text-gray-500">
              Base: média de {average.months === 1 ? '1 mês' : `${average.months} meses`} antes de {monthName(month)}.
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 flex-[2_1_420px]">
          {health.indicators.map(i => (
            <div key={i.key} className="bg-white rounded-xl px-3 py-2.5">
              <p className="text-xs text-gray-500">{i.label}</p>
              <p className={cn(
                'text-lg font-bold tabular-nums',
                i.status === 'ok' ? 'text-emerald-700' : i.status === 'bad' ? 'text-red-700' : 'text-gray-400',
              )}>
                {i.display}
              </p>
              <p className="text-[11px] text-gray-400">{i.target}</p>
            </div>
          ))}
        </div>
      </section>

      {data.natureSplit && data.natureSplit.base > 0 && <NatureSplitBar split={data.natureSplit} />}

      {/* ── Comparativo ───────────────────────────────────────────────────── */}
      <section aria-label="Comparativo" className="bg-white rounded-2xl border border-gray-100 px-5 py-4 flex flex-wrap items-center gap-x-8 gap-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 min-w-[150px]">
          Comparado com<br />
          <span className="text-sm normal-case tracking-normal text-gray-900">{comparison.label}</span>
        </p>
        <Compare label="Entrou" now={current.income} before={comparison.income} higherIsGood />
        <Compare label="Saiu" now={current.expenses} before={comparison.expenses} higherIsGood={false} />
        <Compare label="Sobrou" now={current.left} before={comparison.left} higherIsGood />
      </section>

      {/* ── Entrou / Foi ──────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Quanto entrou">
          <Big value={current.income} color="text-emerald-700" note={average.months > 0 ? `média: ${shortMoney(average.income)}` : undefined} />
          {topIncome.length === 0 ? (
            <p className="text-sm text-gray-400">Nenhuma receita neste mês.</p>
          ) : (
            <ul className="space-y-2">
              {topIncome.map(c => (
                <li key={c.id ?? 'none'} className="flex justify-between text-sm">
                  <span className="text-gray-600">{c.name}</span>
                  <span className="font-semibold tabular-nums text-gray-900">{formatCurrency(c.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Para onde foi" link={{ href: `/reports?month=${month}&year=${year}`, label: 'Ver tudo' }}>
          <Big value={current.expenses} note={average.months > 0 ? `média: ${shortMoney(average.expenses)}` : undefined} />
          {data.uncategorizedExpenses > 0 && (
            <Link
              href={txLink}
              className="flex items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 hover:bg-orange-100"
            >
              <span className="flex items-center gap-2">
                <TriangleAlert className="w-4 h-4 shrink-0" />
                {formatCurrency(data.uncategorizedExpenses)} sem categoria
              </span>
              <span className="font-semibold">Categorizar</span>
            </Link>
          )}
          {topExpenses.length === 0 ? (
            data.uncategorizedExpenses === 0 && <p className="text-sm text-gray-400">Nenhuma despesa neste mês.</p>
          ) : (
            <ul className="space-y-3">
              {topExpenses.map(c => (
                <li key={c.id}>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-700">{c.name}</span>
                    <span className="font-semibold tabular-nums text-gray-900">{formatCurrency(c.amount)}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-gray-100">
                    <div
                      className="h-2 rounded-full bg-emerald-600"
                      style={{ width: `${maxExpense > 0 ? Math.max(2, (c.amount / maxExpense) * 100) : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ── Patrimônio / Próximos 7 dias ──────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Patrimônio" link={{ href: '/accounts', label: 'Detalhes' }}>
          <Big value={data.netWorth} note="contas, investimentos e cartões, hoje" />
        </Card>
        <Card title="Próximos 7 dias" link={{ href: '/alerts', label: 'Todas' }}>
          {upcoming.length === 0 ? (
            <p className="text-sm text-gray-400">Nada vence nos próximos 7 dias.</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.slice(0, 5).map(a => (
                <li key={a.id} className="flex justify-between gap-3 text-sm">
                  <span className="text-gray-700">
                    {a.name}
                    <span className="text-gray-400">
                      {' · '}{a.days_until === 0 ? 'hoje' : a.days_until === 1 ? 'amanhã' : `${a.days_until} dias`}
                    </span>
                  </span>
                  {a.amount != null && (
                    <span className={cn('font-semibold tabular-nums', a.type === 'income' ? 'text-emerald-700' : 'text-gray-900')}>
                      {a.type === 'income' ? '+' : ''}{formatCurrency(a.amount)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {extra}
    </div>
  )
}

function Card({ title, link, children }: { title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section aria-label={title} className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {link && (
          <Link href={link.href} className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1">
            {link.label} <ArrowRight className="w-3 h-3" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

function Big({ value, color = 'text-gray-900', note }: { value: number; color?: string; note?: string }) {
  return (
    <div>
      <p className={cn('text-3xl font-bold tabular-nums', value < 0 ? 'text-red-600' : color)}>{formatCurrency(value)}</p>
      {note && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}
    </div>
  )
}

function Compare({ label, now, before, higherIsGood }: { label: string; now: number; before: number; higherIsGood: boolean }) {
  const change = changePct(now, before)
  const up = now >= before
  const good = up === higherIsGood
  return (
    <div className="flex-1 min-w-[150px]">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-lg font-bold tabular-nums text-gray-900">{shortMoney(now)}</p>
      <p className="text-xs text-gray-500">
        antes: <span className="tabular-nums">{shortMoney(before)}</span>
        {change != null && Math.abs(change) >= 0.005 && (
          <span className={cn('ml-1.5 font-semibold tabular-nums', good ? 'text-emerald-700' : 'text-red-700')}>
            {up ? '▲' : '▼'} {Math.round(Math.abs(change) * 100)}%
          </span>
        )}
      </p>
    </div>
  )
}

function NatureSplitBar({ split }: { split: NatureSplit }) {
  const rows = [
    ...CATEGORY_NATURES.map(n => ({
      key: n.value, label: n.label, color: n.color, amount: split.amounts[n.value],
      target: n.value === 'financeiro' ? null : n.target,
    })),
    { key: 'none', label: 'Sem natureza', color: '#cbd5e1', amount: split.amounts.none, target: null },
  ].filter(r => r.amount > 0 || r.key !== 'none')
  const share = (v: number) => v / split.base
  const saved = Math.max(0, split.base - Object.values(split.amounts).reduce((a, b) => a + b, 0))

  return (
    <section aria-label="Divisão da renda" className="bg-white rounded-2xl border border-gray-100 px-5 py-4 space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="text-sm font-semibold text-gray-900">Como sua renda se divide</h2>
        <p className="text-xs text-gray-500">média de 3 meses · referência 50/30/20</p>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-gray-100">
        {rows.map(r => (
          <div key={r.key} style={{ width: `${Math.min(100, share(r.amount) * 100)}%`, backgroundColor: r.color }} />
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {rows.map(r => {
          const pct = Math.round(share(r.amount) * 100)
          const over = r.target != null && share(r.amount) > r.target
          return (
            <div key={r.key}>
              <p className="text-xs text-gray-500 flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
                {r.label}
              </p>
              <p className={cn('text-base font-bold tabular-nums', over ? 'text-red-700' : 'text-gray-900')}>
                {pct}% <span className="text-xs font-normal text-gray-400">{shortMoney(r.amount)}</span>
              </p>
              {r.target != null && <p className="text-[11px] text-gray-400">até {Math.round(r.target * 100)}%</p>}
              {r.key === 'financeiro' && (
                <p className="text-[11px] text-gray-400">+ sobrou {Math.round(share(saved) * 100)}% · juntos, meta 20%</p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
