import { formatCurrency } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'
import type { PortfolioReturn } from '@/lib/investments/portfolio-return'

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function monthLabel(iso: string): string {
  const [y, m] = iso.split('-')
  return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`
}

function pctText(p: number | null): string {
  if (p === null) return '—'
  const v = (p * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return `${p > 0 ? '+' : ''}${v}%`
}

function fullDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function signed(v: number): string {
  return `${v > 0 ? '+' : ''}${formatCurrency(v)}`
}

function tone(v: number | null) {
  if (v === null || Math.abs(v) < 0.005) return 'text-gray-500'
  return v > 0 ? 'text-emerald-600' : 'text-red-600'
}

/**
 * Rentabilidade da carteira inteira (caixa + ações + opções) pelos extratos
 * importados. Não depende do preço de compra de cada ativo.
 *
 * Hierarquia: valor da carteira → resultado do mês e desde o início → barras
 * por mês → contas detalhadas recolhidas.
 */
export function PortfolioReturnCard({ data, coveredNames = [], others = [] }: {
  data: PortfolioReturn & { returnMissing: boolean }
  /** Contas com extrato mensal importado (as que entram na conta). */
  coveredNames?: string[]
  /** Contas de investimento com saldo que ficam fora (sem extrato mensal). */
  others?: { name: string; balance: number }[]
}) {
  if (data.returnMissing) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs text-amber-800">
        Para ver a rentabilidade da carteira, rode a migração <code className="font-mono">20261213004_investment_positions_return.sql</code> no Supabase e reimporte o PDF da corretora.
      </div>
    )
  }
  if (data.months.length === 0) return null
  const last = data.months[data.months.length - 1]
  const prev = data.months.length > 1 ? data.months[data.months.length - 2] : null
  const recent = [...data.months].reverse()
  const maxAbs = Math.max(...recent.map(m => Math.abs(m.pct ?? 0)), 0.0001)
  const [, lastM] = last.referenceDate.split('-')

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="px-5 pt-4">
        <h2 className="text-sm font-semibold text-gray-900">
          Rentabilidade da carteira{coveredNames.length > 0 && <span className="font-normal text-gray-500"> · {coveredNames.join(', ')}</span>}
        </h2>
        <p className="text-xs text-gray-400 mt-0.5">Até {fullDate(last.referenceDate)}, data do último extrato mensal.</p>
      </div>

      {/* Números principais */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 px-5 py-4">
        <div>
          <p className="text-xs text-gray-500">Valor em {fullDate(last.referenceDate)}</p>
          <p className="text-2xl font-bold text-gray-900 tabular-nums mt-1">{formatCurrency(last.endTotal)}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">Resultado em {MONTHS[Number(lastM) - 1]}</p>
          <p className={cn('text-2xl font-bold tabular-nums mt-1', tone(last.pct))}>{pctText(last.pct)}</p>
          <p className={cn('text-xs tabular-nums', tone(last.gain))}>
            {signed(last.gain)}
            {prev && prev.pct !== null && last.pct !== null && (
              <span className="text-gray-400"> · {monthLabel(prev.referenceDate)}: {pctText(prev.pct)}</span>
            )}
          </p>
        </div>
        <div>
          <p className="text-xs text-gray-500">Desde o início ({data.months.length} {data.months.length === 1 ? 'mês' : 'meses'})</p>
          <p className={cn('text-2xl font-bold tabular-nums mt-1', tone(data.totalPct))}>{pctText(data.totalPct)}</p>
          <p className={cn('text-xs tabular-nums', tone(data.totalGain))}>{signed(data.totalGain)}</p>
        </div>
      </div>

      {/* Mês a mês */}
      <div className="px-5 pb-4 space-y-2">
        {recent.map(m => {
          const w = `${Math.max(2, (Math.abs(m.pct ?? 0) / maxAbs) * 100)}%`
          const positive = (m.pct ?? 0) >= 0
          return (
            <div key={m.referenceDate} className="flex items-center gap-3 text-sm">
              <span className="w-14 shrink-0 text-gray-600">{monthLabel(m.referenceDate)}</span>
              <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                <div className={cn('h-full rounded-full', positive ? 'bg-emerald-500' : 'bg-red-400')} style={{ width: w }} />
              </div>
              <span className={cn('w-16 shrink-0 text-right font-semibold tabular-nums', tone(m.pct))}>{pctText(m.pct)}</span>
              <span className={cn('w-28 shrink-0 text-right text-xs tabular-nums', tone(m.gain))}>{signed(m.gain)}</span>
            </div>
          )
        })}
      </div>

      {others.length > 0 && (
        <p className="mx-5 mb-4 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">
          Não entram aqui: {others.slice(0, 3).map(o => `${o.name} (${formatCurrency(o.balance)})`).join(', ')}
          {others.length > 3 ? ` e mais ${others.length - 3}` : ''}. Para entrar, a conta precisa de extrato mensal da corretora importado.
        </p>
      )}

      {/* Detalhe recolhido */}
      <details className="border-t border-gray-50 group">
        <summary className="px-5 py-3 text-xs text-gray-500 cursor-pointer select-none hover:text-gray-700">
          Ver as contas de cada mês
        </summary>
        <div className="px-5 pb-4 space-y-3">
          {recent.map(m => (
            <div key={m.referenceDate} className="text-xs text-gray-600 tabular-nums">
              <p className="font-medium text-gray-800 mb-1">{monthLabel(m.referenceDate)}</p>
              <div className="grid grid-cols-[1fr_auto] gap-x-6 max-w-sm">
                <span>Carteira no início</span><span className="text-right">{formatCurrency(m.startTotal)}</span>
                <span>{m.netFlows >= 0 ? 'Dinheiro que entrou' : 'Dinheiro que saiu'}</span><span className="text-right">{signed(m.netFlows)}</span>
                <span>Carteira no fim</span><span className="text-right">{formatCurrency(m.endTotal)}</span>
                <span className="font-medium">Ganho do mês</span><span className={cn('text-right font-medium', tone(m.gain))}>{signed(m.gain)}</span>
              </div>
            </div>
          ))}
          <p className="text-[11px] text-gray-400">
            Ganho = fim − início − dinheiro que entrou ou saiu. Aportes e retiradas não contam como ganho.
          </p>
        </div>
      </details>
    </div>
  )
}
