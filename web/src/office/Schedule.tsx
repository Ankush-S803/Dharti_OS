import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarOff, ChevronLeft, ChevronRight, CloudRain, Hand, Route, ShieldX, Sparkles, Ticket, TriangleAlert } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { addDays, api, clock, isoDay, num, weekday } from '@/lib/api'
import { usePost, useSave, type BookingRow } from '@/lib/use'
import { Badge, Button, Card, cn, Confirm, Empty, Field, Input, Load, Modal, PageHead, Select } from '@/ui/kit'
import { useLookups } from './BookingForm'
import { say, tr, trx } from '@/lib/tr'

type Res = { id: number; name: string; kind: string; status: string }
type Block = { id: number; resource_id: number; from: string; to: string; work_from: string; reason: string | null; status: string; booking_id: number | null; ticket_no: number | null; farmer: string | null; village: string | null; service: string | null }
type Board = { day: string; resources: Res[]; blocks: Block[]; busy_days: string[] }
type Slot = { booking_id: number; ticket_no: number; farmer: string; village: string; service: string; start: string; end: string; fair_start: string; shift_minutes: number; crew: { id: number; name: string; travel: number }[] }
type Plan = { id: number; slots: Slot[]; unplaced: number[]; driving_fair: number; driving: number; days: number }

/** Every kind of machine the business has, tractors first, and then the drivers. New kinds show up by themselves. */
function useKinds(res: Res[]): [string, string][] {
  const types = useLookups().data?.types ?? [], own = types.filter((t) => res.some((r) => r.kind === t.code)).sort((a, b) => Number(b.code === 'tractor') - Number(a.code === 'tractor') || Number(b.engine) - Number(a.engine) || a.name.localeCompare(b.name))
  return [...own.map((t): [string, string] => [t.code, t.name]), ['operator', 'Operator']]
}
const LOOK: Record<string, string> = { scheduled: 'bg-brand text-brand-ink', in_progress: 'bg-haldi text-[#1b1400]', done: 'bg-line text-mute', blocked: 'bg-brick-soft text-brick border border-brick/40' }
const A = 6, Z = 18
const hm = (m: number) => m < 60 ? tr('{0} min', m) : `${Math.floor(m / 60)} h${m % 60 ? ` ${tr('{0} min', m % 60)}` : ''}`

export default function Schedule() {
  const [date, setDate] = useState(isoDay()), [plan, setPlan] = useState<Plan>(), [hand, setHand] = useState(false), [leave, setLeave] = useState(false), [rain, setRain] = useState(false), [pick, setPick] = useState<Block>()
  const q = useQuery({ queryKey: ['schedule', date], queryFn: () => api<Board>(`/schedule?day=${date}`), placeholderData: (old) => old })
  const kinds = useKinds(q.data?.resources ?? []), waiting = useQuery({ queryKey: ['bookings', 'waiting', '', 1], queryFn: () => api<{ total: number; rows: BookingRow[] }>('/bookings?status=waiting&page=1&q=') })
  const make = usePost<Plan>('/schedule/plan', undefined, setPlan)
  const stop = useSave(() => api('/schedule/rain-stop', { day: date }), (r: any) => tr('{0} jobs moved. Tickets are safe and farmers have a message.', r.jobs), () => setRain(false))
  const n = waiting.data?.total ?? 0, jobs = new Set(q.data?.blocks.filter((b) => b.status === 'scheduled').map((b) => b.booking_id)).size, from = date < isoDay() ? isoDay() : date  // the day both forms open on
  return (
    <>
      <PageHead title={tr('Schedule')} note={tr('A job holds every machine and person it needs. Driving time is blocked too.')}><Button look="soft" icon={CalendarOff} onClick={() => setLeave(true)}>{tr('Add leave')}</Button><Button look="soft" icon={Hand} disabled={!n} onClick={() => setHand(true)}>{tr('Place by hand')}</Button><Button icon={Sparkles} disabled={!n} busy={make.isPending} onClick={() => make.mutate({})}>{tr('Plan {0} waiting', n)}</Button></PageHead>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button look="soft" aria-label={tr('Previous day')} icon={ChevronLeft} className="px-3" onClick={() => setDate(addDays(date, -1))} /><Input type="date" aria-label={tr('Day')} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-10 w-40" /><Button look="soft" aria-label={tr('Next day')} icon={ChevronRight} className="px-3" onClick={() => setDate(addDays(date, 1))} />
        <span className="ml-1 font-head text-lg font-bold">{date === isoDay() ? tr('Today') : date === addDays(isoDay(), 1) ? tr('Tomorrow') : weekday(date)}</span>
        <div className="flex flex-wrap gap-1.5">{q.data?.busy_days.filter((d) => d !== date && d >= isoDay()).slice(0, 5).map((d) => <button key={d} onClick={() => setDate(d)} className="rounded-full bg-sunk px-3 py-1 text-sm font-semibold hover:bg-line">{weekday(d)}</button>)}</div>
        <div className="ml-auto flex items-center gap-2">{jobs > 0 && date >= isoDay() && <Button look="danger" size="sm" icon={CloudRain} onClick={() => setRain(true)}>{tr('Rain: stop this day')}</Button>}</div>
      </div>
      <Load q={q}>{(d) => <Card className="overflow-hidden"><div className="overflow-x-auto"><div className="min-w-[980px]">
        <div className="sticky top-0 grid grid-cols-[218px_1fr] border-b bg-sunk/70 text-sm font-semibold text-mute"><span className="px-4 py-2">{tr('Machine or person')}</span><div className="relative h-9">{[...Array((Z - A) / 2 + 1)].map((_, i) => <span key={i} className="num absolute top-2" style={{ left: `calc(${((i * 2) / (Z - A)) * 100}% + ${i === (Z - A) / 2 ? -40 : 4}px)` }}>{(A + i * 2) % 12 || 12} {A + i * 2 < 12 ? 'am' : 'pm'}</span>)}</div></div>
        {kinds.map(([kind, title]) => <div key={kind}><p className="border-b bg-page/60 px-4 py-1 text-sm font-semibold text-mute">{say(title)}</p>{d.resources.filter((r) => r.kind === kind).map((r) => <Row key={r.id} r={r} date={date} blocks={d.blocks.filter((b) => b.resource_id === r.id)} onPick={setPick} />)}</div>)}
      </div></div>
        <ul className="flex flex-wrap gap-4 border-t px-4 py-3 text-sm text-mute">{[['bg-brand', tr('Time fixed')], ['bg-haldi', tr('Working now')], ['bg-line', tr('Done')], ['bg-brick-soft border border-brick/40', tr('Leave or repair')], ['driving', tr('Driving')]].map(([c, t]) => <li key={t} className="flex items-center gap-1.5"><span className={cn('size-3.5 rounded', c !== 'driving' && c)} style={c === 'driving' ? STRIPES : undefined} />{t}</li>)}</ul>
      </Card>}</Load>
      <PlanModal plan={plan} onClose={() => setPlan(undefined)} onSaved={(p) => setDate(p.slots[0].start.slice(0, 10))} />
      {hand && <ByHand onClose={() => setHand(false)} rows={waiting.data?.rows ?? []} res={q.data?.resources ?? []} date={from} onSaved={setDate} />}
      {leave && <Leave onClose={() => setLeave(false)} res={q.data?.resources ?? []} date={from} />}
      <Confirm open={rain} onClose={() => setRain(false)} title={tr('Stop work on {0}?', weekday(date))} yes={tr('Stop for rain')} busy={stop.isPending} onYes={() => stop.mutate(undefined)}>{tr('{0} {1} back to the queue. Everyone keeps their ticket and gets a message. Plan again when the soil is ready.', jobs, jobs === 1 ? tr('job goes') : tr('jobs go'))}</Confirm>
      <Modal open={!!pick} onClose={() => setPick(undefined)} title={pick?.ticket_no ? tr('Ticket {0}', pick.ticket_no) : tr('Blocked')}>{pick && <dl className="grid grid-cols-[110px_1fr] gap-y-2">{(pick.ticket_no ? [[tr('Farmer'), `${pick.farmer}, ${pick.village}`], [tr('Machine'), pick.service], [tr('Leaves at'), clock(pick.from)], [tr('Work'), tr('{0} to {1}', clock(pick.work_from), clock(pick.to))]] : [[tr('Reason'), pick.reason], [tr('Until'), weekday(pick.to)]]).map(([k, v]) => <div key={k} className="contents"><dt className="text-mute">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>}{pick?.booking_id && pick.status === 'scheduled' && <p className="mt-4 text-mute">{trx('To change this job, cancel it from {0}, or report a breakdown in the Workshop.', <Link to="/app/bookings" className="font-semibold text-brand underline">{tr('Bookings')}</Link>)}</p>}</Modal>
    </>
  )
}

const STRIPES = { background: 'repeating-linear-gradient(45deg, var(--mute) 0 2px, transparent 2px 6px)', opacity: 0.55 }
function Row({ r, date, blocks, onPick }: { r: Res; date: string; blocks: Block[]; onPick: (b: Block) => void }) {
  const zero = new Date(`${date}T00:00:00+05:30`).getTime(), pct = (t: string) => Math.min(100, Math.max(0, ((new Date(t).getTime() - zero) / 3.6e6 - A) / (Z - A) * 100))
  return (
    <div className="grid grid-cols-[218px_1fr] border-b last:border-0">
      <span className="flex items-center gap-2 truncate px-4 py-2 font-medium">{say(r.name)}{r.status === 'down' && <TriangleAlert className="size-4 shrink-0 text-brick" aria-label={tr('Under repair')} />}</span>
      <div className="relative h-11" style={{ backgroundImage: 'linear-gradient(to right, var(--line) 1px, transparent 1px)', backgroundSize: `${100 / ((Z - A) / 2)}% 100%` }}>
        {blocks.map((b) => { const x0 = pct(b.from), x1 = pct(b.work_from), x2 = pct(b.to); return x2 > x0 && (
          <div key={b.id}>{x1 > x0 && <span className="absolute bottom-1.5 top-1.5 rounded-l-md" title={tr('Driving')} style={{ ...STRIPES, left: `${x0}%`, width: `${x1 - x0}%` }} />}
            <motion.button layout initial={{ opacity: 0, scaleX: 0.7 }} animate={{ opacity: 1, scaleX: 1 }} onClick={() => onPick(b)} title={b.ticket_no ? tr('Ticket {0}, {1}, {2}', b.ticket_no, b.farmer, b.village) : say(b.reason) ?? ''} className={cn('absolute bottom-1.5 top-1.5 origin-left truncate rounded-md px-2 text-left text-sm font-semibold hover:brightness-110', LOOK[b.status])} style={{ left: `${x1}%`, width: `calc(${x2 - x1}% - 2px)` }}>{b.ticket_no ? `${b.ticket_no} ${say(b.village)}` : say(b.reason)}</motion.button></div>) })}
      </div>
    </div>
  )
}

function PlanModal({ plan, onClose, onSaved }: { plan?: Plan; onClose: () => void; onSaved: (p: Plan) => void }) {
  const apply = usePost(`/schedule/plan/${plan?.id}/apply`, (r: any) => tr('{0} jobs are on the board. Farmers have their time.', r.jobs), () => { onSaved(plan!); onClose() })
  if (!plan) return null
  const saved = plan.driving_fair - plan.driving, moved = Math.max(0, ...plan.slots.map((s) => s.shift_minutes))
  return (
    <Modal open onClose={onClose} title={tr('Suggested plan')} note={tr('Nothing is saved until you accept it.')} wide>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-brand-soft p-4"><p className="text-mute">{tr('Placed')}</p><p className="font-head text-2xl font-bold">{tr('{0} jobs', plan.slots.length)}</p><p className="text-sm text-mute">{tr('over {0} {1}', plan.days, plan.days === 1 ? 'day' : 'days')}</p></div>
        <div className="rounded-2xl bg-sky-soft p-4"><p className="text-mute">{tr('Driving')}</p><p className="font-head text-2xl font-bold">{hm(plan.driving)}</p><p className="text-sm text-mute">{saved > 0 ? tr('{0} less than strict ticket order', hm(saved)) : tr('No shorter order keeps everyone within 60 min')}</p></div>
        <div className="rounded-2xl bg-haldi-soft p-4"><p className="text-mute">{tr('Latest anyone moves')}</p><p className="font-head text-2xl font-bold">{moved > 0 ? hm(moved) : tr('Nobody')}</p><p className="text-sm text-mute">{tr('Same day, 60 min at most')}</p></div>
      </div>
      {plan.unplaced.length > 0 && <p className="mt-3 rounded-xl bg-brick-soft px-4 py-3 text-brick">{tr('No free slot yet for ticket {0}. They stay in the queue.', plan.unplaced.join(', '))}</p>}
      <div className="mt-4 max-h-80 overflow-auto rounded-xl border"><table className="w-full min-w-[620px] text-left"><thead className="sticky top-0 bg-sunk text-sm text-mute"><tr>{[tr('Ticket'), tr('Farmer'), tr('Time'), tr('Team'), tr('Change')].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y [&_td]:px-3 [&_td]:py-2">{plan.slots.map((s) => <tr key={s.booking_id}><td className="num font-bold">{s.ticket_no}</td><td>{s.farmer}<span className="block text-sm text-mute">{say(s.village)}, {say(s.service)}</span></td><td className="num whitespace-nowrap">{weekday(s.start)}<span className="block text-sm text-mute">{tr('{0} to {1}', clock(s.start), clock(s.end))}</span></td><td className="text-sm">{s.crew.map((c) => c.name.replace(/^(.*?\b[A-Z]{1,3}\d+)\b.*$/, '$1')).join(', ')}</td><td>{s.shift_minutes > 0 ? <Badge tone="warn">{tr('{0} min later', s.shift_minutes)}</Badge> : s.shift_minutes < 0 ? <Badge tone="good">{tr('{0} sooner', hm(-s.shift_minutes))}</Badge> : <Badge>{tr('Same')}</Badge>}</td></tr>)}</tbody></table></div>
      <div className="mt-4 flex justify-end gap-2"><Button look="soft" onClick={onClose}>{tr('Not now')}</Button><Button icon={Route} busy={apply.isPending} disabled={!plan.slots.length} onClick={() => apply.mutate({})}>{tr('Accept and tell farmers')}</Button></div>
    </Modal>
  )
}

function ByHand({ onClose, rows, res, date, onSaved }: { onClose: () => void; rows: BookingRow[]; res: Res[]; date: string; onSaved: (d: string) => void }) {
  const kinds = new Map(useKinds(res)), [id, setId] = useState(''), [on, setOn] = useState(date), [time, setTime] = useState('09:00'), [crew, setCrew] = useState<Record<string, string>>({}), [no, setNo] = useState(''), [busy, setBusy] = useState(false)
  const b = rows.find((x) => String(x.id) === id), full = b && b.needs.every((k) => crew[k]), done = usePost('/schedule/by-hand', tr('Placed on the board'), () => { onSaved(on); setId(''); setCrew({}); onClose() })
  const send = async () => { setNo(''); setBusy(true); try { await done.mutateAsync({ booking_id: b!.id, start: `${on}T${time}:00+05:30`, crew: b!.needs.map((k) => Number(crew[k])) }) } catch (e: any) { setNo(e.message) } finally { setBusy(false) } }
  return (
    <Modal open onClose={onClose} title={tr('Place a booking by hand')} note={tr('Try a busy machine if you like. The database will refuse it.')}>
      {rows.length ? <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (full) send() }}>
        <Field label={tr('Booking')}>{(a) => <Select {...a} value={id} onChange={(e) => { setId(e.target.value); setCrew({}); setNo('') }}><option value="">{tr('Choose')}</option>{rows.map((r) => <option key={r.id} value={r.id}>{tr('Ticket {0}, {1}, {2}', r.ticket_no, r.farmer, r.service)}</option>)}</Select>}</Field>
        <div className="grid grid-cols-2 gap-4"><Field label={tr('Day')}>{(a) => <Input {...a} type="date" min={isoDay()} value={on} onChange={(e) => setOn(e.target.value)} />}</Field><Field label={tr('Work starts at')}>{(a) => <Input {...a} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field></div>
        {b?.needs.map((k) => <Field key={k} label={say(kinds.get(k)) ?? k}>{(a) => <Select {...a} value={crew[k] ?? ''} onChange={(e) => setCrew({ ...crew, [k]: e.target.value })}><option value="">{tr('Choose')}</option>{res.filter((r) => r.kind === k).map((r) => <option key={r.id} value={r.id} disabled={r.status === 'down'}>{say(r.name)}{r.status === 'down' ? ` (${tr('repair')})` : ''}</option>)}</Select>}</Field>)}
        {b && <p className="text-mute">{tr('About {0} of work on {1} acres, plus driving.', hm(b.minutes), num(b.area_acres))}</p>}
        {no && <motion.p role="alert" animate={{ x: [0, -8, 7, -4, 0] }} className="flex gap-2 rounded-xl bg-brick-soft px-4 py-3 text-brick"><ShieldX className="mt-0.5 size-5 shrink-0" />{no}</motion.p>}
        <Button type="submit" busy={busy} disabled={!full}>{tr('Place it')}</Button>
      </form> : <Empty icon={Ticket} title={tr('Nobody is waiting')}>{tr('New bookings can be placed here.')}</Empty>}
    </Modal>
  )
}

function Leave({ onClose, res, date }: { onClose: () => void; res: Res[]; date: string }) {
  const kinds = useKinds(res), [v, setV] = useState({ resource_id: '', first_day: date, last_day: date, reason: '' }), save = usePost('/schedule/block', tr('Saved. The planner will work around it.'), onClose), min = isoDay()
  return (
    <Modal open onClose={onClose} title={tr('Add leave')} note={tr('For a festival, a wedding, or a machine kept back.')}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...v, resource_id: Number(v.resource_id) }) }}>
        <Field label={tr('Who or what')}>{(a) => <Select {...a} required value={v.resource_id} onChange={(e) => setV({ ...v, resource_id: e.target.value })}><option value="">{tr('Choose')}</option>{kinds.toReversed().map(([k, t]) => <optgroup key={k} label={say(t)}>{res.filter((r) => r.kind === k).map((r) => <option key={r.id} value={r.id}>{say(r.name)}</option>)}</optgroup>)}</Select>}</Field>
        <div className="grid grid-cols-2 gap-4"><Field label={tr('From')}>{(a) => <Input {...a} type="date" required min={min} value={v.first_day} onChange={(e) => setV({ ...v, first_day: e.target.value, last_day: e.target.value > v.last_day ? e.target.value : v.last_day })} />}</Field><Field label={tr('To')}>{(a) => <Input {...a} type="date" required min={v.first_day} value={v.last_day} onChange={(e) => setV({ ...v, last_day: e.target.value })} />}</Field></div>
        <Field label={tr('Reason')} hint={tr('At least 5 letters')}>{(a) => <Input {...a} required minLength={5} maxLength={200} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder={tr('Family wedding')} />}</Field>
        <Button type="submit" busy={save.isPending}>{tr('Save leave')}</Button>
      </form>
    </Modal>
  )
}
