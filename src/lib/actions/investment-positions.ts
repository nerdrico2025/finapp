'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { extractPdfText } from '@/lib/import/pdf-text'
import { detectNectonPdf, parseNectonPdfPosition, type StatementPosition } from '@/lib/import/profiles/necton'
import { computePortfolioReturn, type PortfolioReturn, type StatementPeriod } from '@/lib/investments/portfolio-return'

type Supabase = Awaited<ReturnType<typeof createClient>>

// investment_positions não está no Database tipado (src/types/index.ts é
// mantido à mão); mesmo atalho de installment_plans.
function table(supabase: Supabase, name: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (supabase as unknown as { from: (t: string) => any }).from(name)
}

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /relation .*investment_positions/.test(error.message ?? ''))
}

/** Colunas da rentabilidade (migração 20261213004) ainda não criadas. */
function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42703' || error.code === 'PGRST204' || /(start_total|end_total|net_flows|inflows|period_start)/.test(error.message ?? ''))
}

export interface LatestPosition {
  referenceDate: string
  total: number
  breakdown: { label: string; amount: number }[]
}

/** Posição da carteira no extrato em PDF (hoje só Necton). Null se não houver. */
export async function parseStatementPositionAction(formData: FormData): Promise<StatementPosition | null> {
  const file = formData.get('file') as File | null
  if (!file) return null
  try {
    const text = await extractPdfText(Buffer.from(await file.arrayBuffer()))
    return detectNectonPdf(text) ? parseNectonPdfPosition(text) : null
  } catch {
    return null
  }
}

/** Grava (ou atualiza) a posição de uma conta numa data. */
export async function saveInvestmentPosition(
  accountId: string,
  position: StatementPosition,
): Promise<{ error: string | null; tableMissing: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado', tableMissing: false }

  const { data: account } = await supabase
    .from('accounts').select('id, entity_id').eq('id', accountId).eq('user_id', user.id).maybeSingle()
  if (!account) return { error: 'Conta não encontrada', tableMissing: false }

  const base = {
    user_id: user.id,
    entity_id: (account as { entity_id: string | null }).entity_id,
    account_id: accountId,
    reference_date: position.referenceDate,
    total: position.total,
    breakdown: position.breakdown,
    source: 'statement',
    updated_at: new Date().toISOString(),
  }
  const withReturn = {
    ...base,
    period_start: position.periodStart ?? null,
    start_total: position.startTotal ?? null,
    end_total: position.endTotal ?? null,
    net_flows: position.netFlows ?? null,
    inflows: position.inflows ?? null,
  }
  let { error } = await table(supabase, 'investment_positions').upsert(withReturn, { onConflict: 'account_id,reference_date' })
  // Sem a migração da rentabilidade, grava ao menos a carteira.
  if (error && isMissingColumn(error)) {
    ({ error } = await table(supabase, 'investment_positions').upsert(base, { onConflict: 'account_id,reference_date' }))
  }

  if (error) return { error: isMissingTable(error) ? null : error.message, tableMissing: isMissingTable(error) }
  revalidatePath('/accounts')
  revalidatePath('/investments')
  return { error: null, tableMissing: false }
}

/** Posição mais recente de cada conta de investimento. */
export async function getLatestInvestmentPositions(): Promise<{ positions: Record<string, LatestPosition>; tableMissing: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { positions: {}, tableMissing: false }
  const entityId = await getActiveEntityId(supabase, user.id)

  let q = table(supabase, 'investment_positions')
    .select('account_id, reference_date, total, breakdown')
    .eq('user_id', user.id)
    .order('reference_date', { ascending: false })
    .limit(500)
  if (entityId) q = q.eq('entity_id', entityId)
  const { data, error } = await q
  if (error) return { positions: {}, tableMissing: isMissingTable(error) }

  const positions: Record<string, LatestPosition> = {}
  for (const r of (data ?? []) as { account_id: string; reference_date: string; total: number; breakdown: LatestPosition['breakdown'] }[]) {
    if (positions[r.account_id]) continue // já tem a mais recente
    positions[r.account_id] = { referenceDate: r.reference_date, total: Number(r.total), breakdown: r.breakdown ?? [] }
  }
  return { positions, tableMissing: false }
}

/**
 * Rentabilidade da carteira inteira, mês a mês, com os extratos já
 * importados. returnMissing = faltam as colunas da migração 20261213004.
 */
export async function getPortfolioReturn(): Promise<PortfolioReturn & { returnMissing: boolean; latestAccountId?: string; accountIds?: string[] }> {
  const empty = { months: [], totalGain: 0, totalPct: null, returnMissing: false }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return empty
  const entityId = await getActiveEntityId(supabase, user.id)

  let q = table(supabase, 'investment_positions')
    .select('account_id, reference_date, start_total, end_total, net_flows, inflows')
    .eq('user_id', user.id)
    .not('end_total', 'is', null)
    .order('reference_date', { ascending: true })
    .limit(1000)
  if (entityId) q = q.eq('entity_id', entityId)
  const { data, error } = await q
  if (error) return { ...empty, returnMissing: isMissingColumn(error) }

  type Row = { account_id: string; reference_date: string; start_total: number | null; end_total: number; net_flows: number | null; inflows: number | null }
  const periods: StatementPeriod[] = ((data ?? []) as Row[]).map(r => ({
    accountId: r.account_id,
    referenceDate: r.reference_date,
    startTotal: Number(r.start_total ?? 0),
    endTotal: Number(r.end_total),
    netFlows: Number(r.net_flows ?? 0),
    inflows: Number(r.inflows ?? 0),
  }))
  return { ...computePortfolioReturn(periods), returnMissing: false, latestAccountId: periods[periods.length - 1]?.accountId, accountIds: Array.from(new Set(periods.map(p => p.accountId))) }
}
