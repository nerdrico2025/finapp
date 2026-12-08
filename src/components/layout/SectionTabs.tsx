'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils/cn'
import { useEntityContext } from '@/contexts/EntityContext'
import { findPfGroup, isActive } from './pf-nav'

/**
 * Abas do grupo do menu PF (Planejar, Patrimônio, Transações) no topo das
 * telas que viraram subitens. No PJ não aparece: o menu de lá é plano.
 */
export function SectionTabs({ alertCount = 0 }: { alertCount?: number }) {
  const pathname = usePathname()
  const { activeEntity, isLoading } = useEntityContext()
  if (isLoading || activeEntity?.type === 'business') return null

  const group = findPfGroup(pathname)
  if (!group?.children) return null

  return (
    <nav aria-label={group.label} className="mb-5 flex flex-wrap items-center gap-3">
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">{group.label}</span>
      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
        {group.children.map(c => {
          const on = isActive(pathname, c.href)
          return (
            <Link
              key={c.href}
              href={c.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm transition-colors',
                on ? 'bg-white font-semibold text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800',
              )}
            >
              {c.label}
              {c.badge === 'alerts' && alertCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 flex items-center justify-center bg-amber-500 text-white text-[10px] font-bold rounded-full">
                  {alertCount > 9 ? '9+' : alertCount}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
