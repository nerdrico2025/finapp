import type { Metadata } from 'next'
export const metadata: Metadata = { title: 'Objetivos' }

import Link from 'next/link'
import { getGoals } from '@/lib/actions/goals'
import { createClient } from '@/lib/supabase/server'
import { UpgradeGate } from '@/components/ui/UpgradeGate'
import { cn } from '@/lib/utils/cn'
import { GoalsClient } from '../goals/GoalsClient'
import { DreamListClient } from '../lista-de-sonhos/DreamListClient'

// Objetivos = Metas (valor e prazo definidos) + Lista de Sonhos (ainda sem
// valor). As tabelas continuam separadas; só a tela foi unificada.
const TABS = [
  { key: 'metas', label: 'Metas', hint: 'com valor e prazo' },
  { key: 'sonhos', label: 'Lista de Sonhos', hint: 'ainda sem valor' },
] as const

export default async function ObjetivosPage({ searchParams }: { searchParams: { aba?: string } }) {
  const aba = searchParams.aba === 'sonhos' ? 'sonhos' : 'metas'

  let content: React.ReactNode
  if (aba === 'metas') {
    const { data: goals } = await getGoals()
    content = <GoalsClient goals={goals ?? []} />
  } else {
    const supabase = await createClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: lists } = await (supabase as any)
      .from('dream_lists')
      .select('*, dream_items(*)')
      .order('created_at', { ascending: false })
    content = (
      <UpgradeGate feature="canAccessDreamList">
        <DreamListClient initialLists={lists ?? []} />
      </UpgradeGate>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Objetivos</h1>
        <p className="mt-0.5 text-sm text-gray-500">O que você está juntando dinheiro para conquistar.</p>
      </div>
      <div role="tablist" className="inline-flex gap-1 rounded-xl bg-gray-100 p-1">
        {TABS.map(t => (
          <Link
            key={t.key}
            role="tab"
            aria-selected={aba === t.key}
            href={t.key === 'metas' ? '/objetivos' : '/objetivos?aba=sonhos'}
            className={cn(
              'rounded-lg px-4 py-2 text-sm transition-colors',
              aba === t.key ? 'bg-white font-semibold text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800',
            )}
          >
            {t.label} <span className="hidden sm:inline text-xs font-normal text-gray-400">· {t.hint}</span>
          </Link>
        ))}
      </div>
      {content}
    </div>
  )
}
