import {
  LayoutDashboard, ArrowLeftRight, PieChart, Wallet, BarChart2,
} from 'lucide-react'

export type NavItem = {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number | string }>
  badge?: 'alerts'
  /** Subitens (só no PF). O item abre o primeiro subitem. */
  children?: { href: string; label: string; badge?: 'alerts' }[]
}

// PF: 5 itens que respondem "quanto entrou, para onde foi, como está a saúde".
// As telas antigas continuam existindo; viraram subitens.
export const PF_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Início', icon: LayoutDashboard },
  {
    href: '/transactions', label: 'Transações', icon: ArrowLeftRight,
    children: [
      { href: '/transactions', label: 'Lançamentos' },
      { href: '/categories',   label: 'Categorias' },
    ],
  },
  {
    href: '/budgets', label: 'Planejar', icon: PieChart, badge: 'alerts',
    children: [
      { href: '/budgets',  label: 'Orçamentos' },
      { href: '/alerts',   label: 'Contas e receitas fixas', badge: 'alerts' },
      { href: '/parcelamentos', label: 'Parcelamentos' },
      { href: '/previsao', label: 'Previsão' },
    ],
  },
  {
    href: '/accounts', label: 'Patrimônio', icon: Wallet,
    children: [
      { href: '/accounts',        label: 'Contas' },
      { href: '/investments',     label: 'Investimentos' },
      { href: '/objetivos',       label: 'Objetivos' },
    ],
  },
  { href: '/reports', label: 'Relatórios', icon: BarChart2 },
]


export function isActive(pathname: string, href: string): boolean {
  if (href === '/transactions') return pathname === '/transactions'
  return pathname === href || pathname.startsWith(href + '/')
}

/** Grupo do menu PF que contém a rota atual, quando ela é um subitem. */
export function findPfGroup(pathname: string): NavItem | null {
  return PF_NAV.find(i => i.children?.some(c => isActive(pathname, c.href))) ?? null
}
