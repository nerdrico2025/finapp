/**
 * Natureza da despesa (visão 50/30/20), definida na categoria mãe do PF.
 * Subcategorias herdam a natureza da mãe.
 *
 * Os valores devem bater com o CHECK de `categories.nature`
 * (supabase/migrations/20261208001_category_nature.sql).
 */
export const CATEGORY_NATURES = [
  { value: 'essencial',      label: 'Essencial',      hint: 'moradia, mercado, saúde, transporte', target: 0.5, color: '#059669' },
  { value: 'estilo_de_vida', label: 'Estilo de vida', hint: 'lazer, restaurantes, assinaturas',     target: 0.3, color: '#f59e0b' },
  { value: 'financeiro',     label: 'Financeiro',     hint: 'dívidas, investimentos, reserva',      target: 0.2, color: '#3b82f6' },
] as const

export type CategoryNature = typeof CATEGORY_NATURES[number]['value']

export const CATEGORY_NATURE_VALUES = CATEGORY_NATURES.map(n => n.value) as [CategoryNature, ...CategoryNature[]]

export function toCategoryNature(v: string | null | undefined): CategoryNature | null {
  return (CATEGORY_NATURE_VALUES as readonly string[]).includes(v ?? '') ? (v as CategoryNature) : null
}
