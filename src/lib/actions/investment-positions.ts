'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { extractPdfText } from '@/lib/import/pdf-text'
import { detectNectonPdf, parseNectonPdfPosition, type StatementPosition } from '@/lib/import/profiles/necton'

type Supabase = Awaited<ReturnType<typeof createClient>>

// investment_positions não está no Database tipado (src/types/index.ts é
// mantido à mão); mesmo atalho de installment_plans.
function table(supabase: Supabase, name: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (supabase as unknown as { from: (t: string) => any }).from(name)
}

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /investment_positions/.test(error.message ?? ''))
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

  const { error } = await table(supabase, 'investment_positions').upsert({
    user_id: user.id,
    entity_id: (account as { entity_id: string | null }).entity_id,
    account_id: accountId,
    reference_date: position.referenceDate,
    total: position.total,
    breakdown: position.breakdown,
    source: 'statement',
    updated_at: new Date().toISOString(),
  }, { onConflict: 'account_id,reference_date' })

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
