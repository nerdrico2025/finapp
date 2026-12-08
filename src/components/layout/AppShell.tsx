'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { SectionTabs } from './SectionTabs'
import type { Profile } from '@/types'

interface Props {
  children: React.ReactNode
  profile: Profile | null
  alertCount: number
  isAdmin: boolean
}

export function AppShell({ children, profile, alertCount, isAdmin }: Props) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const pathname = usePathname()

  // Close sidebar on navigation
  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-20 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        alertCount={alertCount}
        isAdmin={isAdmin}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          profile={profile}
          onMenuClick={() => setSidebarOpen(true)}
        />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <SectionTabs alertCount={alertCount} />
          {children}
        </main>
      </div>
    </div>
  )
}
