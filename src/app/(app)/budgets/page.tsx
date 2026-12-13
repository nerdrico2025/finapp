import type { Metadata } from 'next'
export const metadata: Metadata = { title: 'Orçamentos' }

import { getBudgetOverview } from '@/lib/actions/budgets'
import { getCategories } from '@/lib/actions/categories'
import { BudgetsClient } from './BudgetsClient'

export default async function BudgetsPage() {
  const [data, { data: categories }] = await Promise.all([
    getBudgetOverview(),
    getCategories('expense'),
  ])

  if (!data) return null

  return <BudgetsClient data={data} categories={categories ?? []} />
}
