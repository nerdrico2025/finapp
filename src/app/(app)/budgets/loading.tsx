import { Skeleton } from '@/components/ui/Skeleton'
export default function BudgetsLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1"><Skeleton className="h-7 w-28" /><Skeleton className="h-4 w-48" /></div>
        <Skeleton className="h-10 w-36 rounded-xl" />
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 grid grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="p-5 space-y-1">
            <Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-28" /><Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
        <Skeleton className="h-4 w-64" /><Skeleton className="h-2.5 w-full rounded-full" />
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="px-5 py-3 flex items-center gap-3">
            <Skeleton className="w-8 h-8 rounded-lg shrink-0" /><Skeleton className="h-4 w-40" />
            <div className="flex-1" /><Skeleton className="h-4 w-20" /><Skeleton className="h-2 w-40 rounded-full" /><Skeleton className="h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
