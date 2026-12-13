import type { Metadata } from 'next'
export const metadata: Metadata = { title: 'Contas' }

import { getAccounts, getInactiveAccounts, getTotalBalance } from '@/lib/actions/accounts'
import { getLatestInvestmentPositions } from '@/lib/actions/investment-positions'
import { AccountsClient } from './AccountsClient'

export default async function AccountsPage() {
  const [{ data: accounts }, { data: inactiveAccounts }, { total }, { positions }] = await Promise.all([
    getAccounts(),
    getInactiveAccounts(),
    getTotalBalance(),
    getLatestInvestmentPositions(),
  ])

  return (
    <AccountsClient
      accounts={accounts ?? []}
      inactiveAccounts={inactiveAccounts ?? []}
      totalBalance={total}
      positions={positions}
    />
  )
}
