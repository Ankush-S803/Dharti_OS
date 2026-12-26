import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Info, Radio, Ticket } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, clock, day } from '@/lib/api'
import { useLive } from '@/lib/session'
import type { Slot } from '@/lib/use'
import { SlotName } from '@/ui/Slot'
import { Badge, Card, Empty, Load, SearchBox, ThemeSwitch } from '@/ui/kit'
import { Lang } from '@/ui/Lang'
import { Logo } from '@/ui/Mascot'

type T = { ticket_no: number; name: string; village: string; village_hi: string; service: string; service_hi: string; status: string; place: number | null; planned_start: string | null; wanted_on: string; slot: Slot; moved_reason: string | null }
export default function Queue() {
  const { t, i18n } = useTranslation(), hi = i18n.language === 'hi', [find, setFind] = useState('')
  const q = useQuery({ queryKey: ['queue'], queryFn: () => api<{ waiting: T[]; scheduled: T[] }>('/public/queue'), refetchInterval: 60_000 })
  useLive(true)
  const match = (x: T) => !find.trim() || [String(x.ticket_no), x.village, x.village_hi, x.name].some((s) => s.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <div lang={i18n.language}>
      <header className="field-night"><div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4"><Link to="/"><Logo light /></Link><div className="flex items-center gap-3 text-ink"><Lang /><ThemeSwitch onDark /></div></div>
        <div className="mx-auto max-w-5xl px-5 pb-5 pt-1"><h1 className="text-[30px]">{t('queue.title')}</h1><p className="max-w-2xl opacity-90">{t('queue.note')}</p><p className="mt-1.5 inline-flex items-center gap-2 text-sm"><Radio className="size-4 text-[#f1cb6b]" />{t('queue.updates')}</p></div></header>
      <main className="mx-auto max-w-5xl px-5 py-5"><div className="mb-4 max-w-md"><SearchBox label={t('queue.find')} value={find} onChange={setFind} /></div>
        <Load q={q}>{(d) => { const waiting = d.waiting.filter(match), fixed = d.scheduled.filter(match); return <div className="grid gap-6 lg:grid-cols-2">
          <section><h2 className="mb-3 text-xl">{t('queue.waiting')} <span className="text-mute">{d.waiting.length}</span></h2><ol className="grid gap-2.5"><AnimatePresence initial={false}>{waiting.map((x) => <motion.li key={x.ticket_no} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 350, damping: 34 }}><Card className="px-4 py-3"><div className="flex items-center gap-4"><span className="num w-9 text-center font-head text-2xl font-bold text-mute" aria-label={`${t('queue.place')} ${x.place}`}>{x.place}</span><div className="flex-1"><p className="font-semibold">{x.name}, {hi ? x.village_hi : x.village}</p><p className="text-mute">{hi ? x.service_hi : x.service}, {day(x.wanted_on)}{x.slot !== 'any' && <>, <SlotName slot={x.slot} /></>}</p></div><span className="num rounded-xl bg-haldi-soft px-3 py-1 text-center font-head text-xl font-bold leading-tight text-haldi-ink"><span className="block font-sans text-xs font-semibold">{t('queue.token')}</span>{x.ticket_no}</span></div>{x.moved_reason && <p className="mt-2 flex gap-1.5 rounded-lg bg-sky-soft px-3 py-1.5 text-sm text-sky"><Info className="mt-0.5 size-4 shrink-0" />{t('queue.moved')} {x.moved_reason}</p>}</Card></motion.li>)}</AnimatePresence></ol>{!waiting.length && <Card><Empty icon={Ticket} title={t(find ? 'queue.noMatch' : 'queue.none')}>{!find && t('queue.noneNote')}</Empty></Card>}</section>
          <section><h2 className="mb-3 text-xl">{t('queue.fixed')} <span className="text-mute">{d.scheduled.length}</span></h2><ul className="grid gap-2.5">{fixed.map((x) => <li key={x.ticket_no}><Card className="flex items-center gap-4 px-4 py-3"><span className="num w-12 font-head text-xl font-bold">{x.ticket_no}</span><div className="flex-1"><p className="font-semibold">{x.name}, {hi ? x.village_hi : x.village}</p><p className="text-mute">{hi ? x.service_hi : x.service}</p></div><div className="num text-right">{x.status === 'in_progress' ? <Badge tone="good">{t('queue.working')}</Badge> : <><p className="font-semibold">{day(x.planned_start!)}</p><p className="text-mute">{clock(x.planned_start!)}</p></>}</div></Card></li>)}</ul></section>
        </div> }}</Load>
      </main>
    </div>
  )
}
