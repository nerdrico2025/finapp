'use server'

import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { computeTotalBalance } from '@/lib/accounts/balance'
import {
  buildMeuMes, meuMesDateRange, todayInSaoPaulo,
  type FixedBill, type MeuMes, type MeuMesCategory, type MeuMesTx,
} from '@/lib/dashboard/meu-mes'

export interface MeuMesData extends MeuMes {
  /** Soma de todas as contas ativas, investimentos e cartões incluídos. */
  netWorth: number
  today: string
}

export async function getMeuMes(month: number, year: number): Promise<MeuMesData | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const entityId = await getActiveEntityId(supabase, user.id)
  const { from, to } = meuMesDateRange(month, year)

  let txQuery = supabase
    .from('transactions')
    .select('type, amount, date, category:categories(id, name, icon, color, parent_id)')
    .eq('user_id', user.id)
    .in('type', ['income', 'expense'])
    .gte('date', from)
    .lt('date', to)
  let accQuery = supabase
    .from('accounts')
    .select('type, balance, include_in_total, is_active')
    .eq('user_id', user.id)
    .eq('is_active', true)
  let billQuery = supabase
    .from('bill_alerts')
    .select('amount, frequency')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .eq('type', 'expense')

  if (entityId) {
    txQuery = txQuery.eq('entity_id', entityId)
    accQuery = accQuery.eq('entity_id', entityId)
    billQuery = billQuery.eq('entity_id', entityId)
  }

  const [{ data: txData }, { data: accounts }, { data: bills }] = await Promise.all([txQuery, accQuery, billQuery])
  const txs = (txData ?? []) as unknown as MeuMesTx[]

  const parentIds = Array.from(new Set(txs.map(t => t.category?.parent_id).filter((id): id is string => !!id)))
  const parents = new Map<string, MeuMesCategory>()
  if (parentIds.length > 0) {
    const { data } = await supabase
      .from('categories')
      .select('id, name, icon, color, parent_id')
      .in('id', parentIds)
    for (const p of (data ?? []) as MeuMesCategory[]) parents.set(p.id, p)
  }

  // Natureza 50/30/20 em consulta separada e tolerante: se a coluna ainda não
  // existir (migração não aplicada), a tela continua funcionando sem ela.
  let natures: Map<string, string | null> | undefined
  const catIds = Array.from(new Set([...parentIds, ...txs.map(t => t.category?.id).filter((id): id is string => !!id)]))
  if (catIds.length > 0) {
    const { data: natRows, error: natError } = await supabase
      .from('categories')
      .select('id, nature')
      .in('id', catIds)
    if (!natError && natRows) {
      natures = new Map((natRows as { id: string; nature: string | null }[]).map(r => [r.id, r.nature]))
    }
  }

  const accs = accounts ?? []
  const today = todayInSaoPaulo()
  const result = buildMeuMes({
    month, year, today, txs, parents,
    liquidBalance: computeTotalBalance(accs),
    fixedBills: (bills ?? []) as FixedBill[],
    natures,
  })

  return {
    ...result,
    netWorth: accs.reduce((s, a) => s + Number(a.balance ?? 0), 0),
    today,
  }
}
