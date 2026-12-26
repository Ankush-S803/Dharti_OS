// The part of the day for a job, with how many machines are still free.
import { useQuery } from '@tanstack/react-query'
import { Clock, CloudSun, Sun, Sunrise } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api, isoDay } from '@/lib/api'
import type { Slot } from '@/lib/use'
import { cn } from './kit'

const SLOTS = [['morning', Sunrise], ['midday', Sun], ['afternoon', CloudSun], ['any', Clock]] as const
type Free = { free: Record<Slot, number>; minutes: number; waiting: number }
const useFree = (service: string, field: string | number | undefined, day: string) => useQuery({
  queryKey: ['availability', service, String(field), day], enabled: !!service && !!field && day >= isoDay(),
  queryFn: () => api<Free>(`/availability?service=${service}&field_id=${field}&day=${day}`),
})

export function SlotPicker({ service, field, day, value, onChange }: { service: string; field?: string | number; day: string; value: Slot; onChange: (s: Slot) => void }) {
  const { t } = useTranslation(), d = useFree(service, field, day).data
  return (
    <fieldset><legend className="mb-1 font-semibold">{t('slot.title')}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{SLOTS.map(([k, Icon]) => { const n = d?.free[k]; return (
        <label key={k} className="flex cursor-pointer flex-col rounded-xl border px-3 py-2 has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:outline-2">
          <input type="radio" name="slot" className="sr-only" value={k} checked={value === k} onChange={() => onChange(k)} />
          <span className="flex items-center gap-1.5 font-semibold leading-tight"><Icon className="size-4 shrink-0 text-haldi-ink" aria-hidden="true" />{t(`slot.${k}`)}</span>
          <span className="num text-sm text-mute">{t(`slot.${k}_hours`)}</span>
          {n !== undefined && <span className={cn('text-sm font-semibold', n ? 'text-brand' : 'text-brick')}>{n ? t('slot.free', { n }) : t('slot.full')}</span>}
        </label>) })}</div>
      {d && !d.free[value] && <p role="status" className="mt-2 rounded-xl bg-haldi-soft px-3 py-2 text-haldi-ink">{t(d.free.any ? 'slot.otherTime' : 'slot.noneFree')}</p>}
    </fieldset>
  )
}
export function SlotName({ slot }: { slot: Slot }) {
  const { t } = useTranslation()
  return slot === 'any' ? null : <>{t(`slot.${slot}`)}, {t(`slot.${slot}_hours`)}</>
}
