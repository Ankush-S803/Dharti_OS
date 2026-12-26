import { queryOptions, useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api, queryClient, showError } from './api'
import { learn } from './tr'

/** Save something: show the result as a toast, then refresh what is on screen. */
export function useSave<V, R = any>(save: (v: V) => Promise<R>, done?: string | ((r: R, v: V) => string | void), after?: (r: R, v: V) => void) {
  return useMutation({
    mutationFn: save,
    onSuccess: (r, v) => {
      const text = typeof done === 'function' ? done(r, v) : done
      if (text) toast.success(text)
      queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'start' })
      after?.(r, v)
    },
    onError: showError,
  })
}
export const usePost = <R = any>(path: string, done?: string | ((r: R, v: any) => string | void), after?: (r: R, v: any) => void) => useSave<any, R>((body) => api<R>(path, body ?? {}), done, after)

/** Waits until typing stops before searching. */
export function useSlow<T>(value: T, ms = 250) {
  const [v, set] = useState(value)
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

export type MachineType = { code: string; name: string; name_hi: string; engine: boolean }
export type Slot = 'any' | 'morning' | 'midday' | 'afternoon'
export type Lookups = {
  villages: { id: number; name: string; acres_per_bigha: number; lat: number; lng: number }[]; groups: { id: number; name: string; leader: string }[]
  services: { code: string; name: string; name_hi: string; unit: string; rate: number; needs: string[] }[]; types: MachineType[]; no_machine: string; crops: string[]
}
export type BookingRow = {
  id: number; ticket_no: number; farmer: string; farmer_id: number; phone: string; village: string; field: string; service: string; service_code: string; crop: string; area_acres: number; wanted_on: string
  status: string; planned_start: string | null; planned_end: string | null; moved_reason: string | null; needs: string[]; minutes: number; note: string | null; slot: Slot; cancel_reason: string | null; cancel_note: string | null
}
export type FarmerRow = { id: number; name: string; phone: string; village: string; village_id: number; group: string | null; group_id: number | null; crop_sale_on: string | null; dues: number; acres: number; fields: number }
export type FieldRow = { id: number; name: string; area_acres: number; entered_value: number | null; entered_unit: string; source: string; shape?: GeoJSON.Polygon | null }
/** Villages, groups, machines and work of this business. Every office page needs them, so they are fetched once. */
export const lookupsQuery = queryOptions({ queryKey: ['lookups'], queryFn: async () => { const d = await api<Lookups>('/lookups'); learn(d.services); learn(d.types); return d }, staleTime: 600_000 })
