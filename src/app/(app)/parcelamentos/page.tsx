import type { Metadata } from 'next'
export const metadata: Metadata = { title: 'Parcelamentos' }

import { redirect } from 'next/navigation'
import { getParcelamentos } from '@/lib/actions/parcelamentos'
import { ParcelamentosClient } from './ParcelamentosClient'

export default async function ParcelamentosPage() {
  const data = await getParcelamentos()
  if (!data) redirect('/login')
  return <ParcelamentosClient data={data} />
}
