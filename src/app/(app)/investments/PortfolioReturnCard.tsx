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

function tone(v: number | null) {
  if (v === null || Math.abs(v) < 0.005) return 'text-gray-500'
  return v > 0 ? 'text-emerald-600' : 'text-red-600'
}

/**
 * Rentabilidade da carteira inteira (caixa + ações + opções) pelos extratos
 * importados. Não depende do preço de compra de cada ativo.
 */
export function PortfolioReturnCard({ data }: { data: PortfolioReturn & { returnMissing: boolean } }) {
  if (data.returnMissing) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs text-amber-800">
        Para ver a rentabilidade da carteira, rode a migração <code className="font-mono">20261213004_investment_positions_return.sql</code> no Supabase e reimporte o PDF da corretora.
      </div>
    )
  }
  if (data.months.length === 0) return null
  const last = data.months[data.months.length - 1]

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Rentabilidade da carteira</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Caixa + ações + opções, pelo extrato. Aportes e retiradas não contam como ganho.
          </p>
        </div>
        <div className="flex gap-6">
          <div className="text-right">
            <p className="text-xs text-gray-500">{monthLabel(last.referenceDate)}</p>
            <p className={cn('text-lg font-bold tabular-nums', tone(last.pct))}>{pctText(last.pct)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Acumulado ({data.months.length} {data.months.length === 1 ? 'mês' : 'meses'})</p>
            <p className={cn('text-lg font-bold tabular-nums', tone(data.totalPct))}>
              {pctText(data.totalPct)}
              <span className={cn('ml-2 text-sm font-semibold', tone(data.totalGain))}>
                {data.totalGain > 0 ? '+' : ''}{formatCurrency(data.totalGain)}
              </span>
            </p>
          </div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-400 text-right">
              <th className="px-5 py-2 text-left font-medium">Mês</th>
              <th className="px-3 py-2 font-medium">Início</th>
              <th className="px-3 py-2 font-medium">Aportes − retiradas</th>
              <th className="px-3 py-2 font-medium">Fim</th>
              <th className="px-3 py-2 font-medium">Ganho</th>
              <th className="px-5 py-2 font-medium">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50 tabular-nums">
            {[...data.months].reverse().map(m => (
              <tr key={m.referenceDate} className="text-right">
                <td className="px-5 py-2 text-left text-gray-700">{monthLabel(m.referenceDate)}</td>
                <td className="px-3 py-2 text-gray-600">{formatCurrency(m.startTotal)}</td>
                <td className="px-3 py-2 text-gray-600">{m.netFlows > 0 ? '+' : ''}{formatCurrency(m.netFlows)}</td>
                <td className="px-3 py-2 text-gray-600">{formatCurrency(m.endTotal)}</td>
                <td className={cn('px-3 py-2 font-medium', tone(m.gain))}>{m.gain > 0 ? '+' : ''}{formatCurrency(m.gain)}</td>
                <td className={cn('px-5 py-2 font-semibold', tone(m.pct))}>{pctText(m.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-[11px] text-gray-400 border-t border-gray-50">
        % do mês = ganho ÷ (total no início + aportes). Acumulado = meses encadeados.
      </p>
    </div>
  )
}
