import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowUpNarrowWide, CalendarRange, Info, Plus, Ticket, UsersRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { addDays, api, clock, day, isoDay, num, weekday } from '@/lib/api'
import { useMe } from '@/lib/session'
import { usePost, useSlow, type BookingRow, type FieldRow, type Slot } from '@/lib/use'
import { Button, Empty, Field, Input, Load, Modal, PageHead, Pager, Pills, SearchBox, Select, Status, Table, TextArea } from '@/ui/kit'
import { SlotName, SlotPicker } from '@/ui/Slot'
import { BookingForm, useLookups } from './BookingForm'
import { Goodbye, WHY } from './Goodbye'
import { say, tr } from '@/lib/tr'

type Show = 'waiting' | 'scheduled' | 'in_progress' | 'done' | 'cancelled'
export default function Bookings() {
  const [show, setShow] = useState<Show>('waiting'), [text, setText] = useState(''), [page, setPage] = useState(1), [form, setForm] = useState(false), [bulk, setBulk] = useState(false), [jump, setJump] = useState<BookingRow>(), [drop, setDrop] = useState<BookingRow>(), slow = useSlow(text), me = useMe(), go = useNavigate(), asked = !!(useSearch({ strict: false }) as { book?: unknown }).book
  useEffect(() => { if (asked) { setForm(true); go({ to: '/app/bookings', search: {} as never, replace: true }) } }, [asked])          // came from "Book a machine" on the home page
  const q = useQuery({ queryKey: ['bookings', show, slow, page], queryFn: () => api<{ counts: Record<string, number>; total: number; rows: BookingRow[] }>(`/bookings?status=${show}&page=${page}&q=${encodeURIComponent(slow)}`), placeholderData: (old) => old })
  const n = q.data?.counts ?? {}
  return (
    <>
      <PageHead title={tr('Bookings')} note={tr('Waiting bookings are in queue order. Ticket numbers never change.')}><Button look="soft" icon={UsersRound} onClick={() => setBulk(true)}>{tr('Book for a group')}</Button><Button icon={Plus} onClick={() => setForm(true)}>{tr('New booking')}</Button></PageHead>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Pills label={tr('Show')} value={show} onChange={(v) => { setShow(v); setPage(1) }} options={[['waiting', tr('Waiting {0}', n.waiting ?? 0)], ['scheduled', tr('Time fixed {0}', n.scheduled ?? 0)], ['in_progress', tr('Working {0}', n.in_progress ?? 0)], ['done', tr('Done {0}', n.done ?? 0)], ['cancelled', tr('Cancelled {0}', n.cancelled ?? 0)]]} /><SearchBox label={tr('Farmer, village, mobile or ticket')} value={text} onChange={(v) => { setText(v); setPage(1) }} /></div>
      <Table busy={q.isPending} head={[tr('Ticket'), tr('Farmer'), tr('Machine'), tr('Field'), show === 'waiting' ? tr('Wanted on') : tr('Time'), tr('Status'), '']} empty={<Empty icon={Ticket} title={text ? tr('No booking matches') : tr('No bookings here')}>{text ? tr('Try a different name or number.') : tr('New bookings show up here with their ticket.')}</Empty>}>
        {(q.data?.rows ?? []).map((b) => (
          <tr key={b.id}><td><span className="num font-head text-lg font-bold">{b.ticket_no}</span>{b.moved_reason && <p className="flex max-w-40 items-start gap-1 text-sm text-haldi-ink"><Info className="mt-0.5 size-3.5 shrink-0" />{say(b.moved_reason)}</p>}</td><td><Link to="/app/farmers/$id" params={{ id: String(b.farmer_id) }} className="font-semibold hover:underline">{b.farmer}</Link><p className="text-sm text-mute">{say(b.village)}</p></td><td>{say(b.service)}<p className="text-sm text-mute">{say(b.crop)}</p></td><td>{say(b.field)}<p className="num text-sm text-mute">{tr('{0} acres', num(b.area_acres))}</p></td>
            <td className="num whitespace-nowrap">{b.planned_start ? <>{weekday(b.planned_start)}<p className="text-sm text-mute">{clock(b.planned_start)}{b.planned_end && ` ${tr('to {0}', clock(b.planned_end))}`}</p></> : weekday(b.wanted_on)}{b.slot !== 'any' && <p className="text-sm font-medium text-haldi-ink"><SlotName slot={b.slot} /></p>}</td><td><Status is={b.status} />{b.cancel_reason && <p className="mt-1 text-sm font-medium">{say(WHY[b.cancel_reason])}</p>}{b.cancel_note && <p lang="hi" className="max-w-60 text-sm text-mute">{b.cancel_note}</p>}</td>
            <td><div className="flex justify-end gap-1.5">{b.status === 'waiting' && me?.role === 'owner' && <Button look="soft" size="sm" icon={ArrowUpNarrowWide} onClick={() => setJump(b)}>{tr('Move up')}</Button>}{['waiting', 'scheduled'].includes(b.status) && <Button look="plain" size="sm" onClick={() => setDrop(b)}>{tr('Cancel')}</Button>}</div></td></tr>
        ))}
      </Table>
      <Pager page={page} total={q.data?.total ?? 0} onPage={setPage} />
      {show === 'waiting' && !!q.data?.total && <div className="mt-5 flex justify-end"><Link to="/app/schedule"><Button size="lg" icon={CalendarRange}>{tr('Plan these bookings')}</Button></Link></div>}
      <BookingForm open={form} onClose={() => setForm(false)} />
      <Bulk open={bulk} onClose={() => setBulk(false)} />
      <Jump b={jump} onClose={() => setJump(undefined)} />
      <Goodbye open={!!drop} onClose={() => setDrop(undefined)} path={`/bookings/${drop?.id}/cancel`} title={tr('Cancel ticket {0}?', drop?.ticket_no)} note={tr('{0} loses this place in the queue and gets a message. This can\'t be undone.', drop?.farmer)} yes={tr('Cancel booking')} done={tr('Booking cancelled. The farmer has a message.')} />
    </>
  )
}

function Jump({ b, onClose }: { b?: BookingRow; onClose: () => void }) {
  const [before, setBefore] = useState(''), [reason, setReason] = useState('')
  const save = usePost('/queue/jump', tr('Moved up. The reason is on the public queue.'), () => { setBefore(''); setReason(''); onClose() })
  return (
    <Modal open={!!b} onClose={onClose} title={tr('Move ticket {0} up', b?.ticket_no)} note={tr('Only the owner can do this. Everyone will see your reason on the public queue.')}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ ticket: b!.ticket_no, before: Number(before), reason }) }}>
        <Field label={tr('Put it before ticket')}>{(a) => <Input {...a} required value={before} onChange={(e) => setBefore(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />}</Field>
        <Field label={tr('Reason')} hint={tr('At least 5 letters')}>{(a) => <TextArea {...a} required minLength={5} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Seed is already wet and will spoil')} />}</Field>
        <Button type="submit" busy={save.isPending} disabled={!before || reason.trim().length < 5}>{tr('Move up')}</Button>
      </form>
    </Modal>
  )
}

function Bulk({ open, onClose }: { open: boolean; onClose: () => void }) {
  const look = useLookups().data, [group, setGroup] = useState(''), [off, setOff] = useState<Set<number>>(new Set()), [v, setV] = useState({ service: 'seed_drill', crop: 'Wheat', wanted_on: addDays(isoDay(), 1), slot: 'any' as Slot })
  const q = useQuery({ queryKey: ['bookings', 'group', group], queryFn: () => api<(FieldRow & { farmer: string })[]>(`/groups/${group}/fields`), enabled: !!group })
  const picked = useMemo(() => (q.data ?? []).filter((f) => !off.has(f.id)), [q.data, off]), g = look?.groups.find((x) => String(x.id) === group)
  const save = usePost<{ tickets: number[] }>('/bookings/bulk', (r) => tr('{0} tickets made: {1} to {2}', r.tickets.length, Math.min(...r.tickets), Math.max(...r.tickets)), onClose)
  return (
    <Modal open={open} onClose={onClose} title={tr('Book for a group')} note={tr('Each family gets its own ticket. Same rate for all, no better place in the queue.')} wide>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Group')}>{(a) => <Select {...a} value={group} onChange={(e) => { setGroup(e.target.value); setOff(new Set()) }}><option value="">{tr('Choose')}</option>{look?.groups.map((x) => <option key={x.id} value={x.id}>{say(x.name)}</option>)}</Select>}</Field>
        <Field label={tr('Machine')}>{(a) => <Select {...a} value={v.service} onChange={(e) => setV({ ...v, service: e.target.value })}>{look?.services.map((s) => <option key={s.code} value={s.code}>{say(s.name)}</option>)}</Select>}</Field>
        <Field label={tr('Crop')}>{(a) => <Select {...a} value={v.crop} onChange={(e) => setV({ ...v, crop: e.target.value })}>{look?.crops.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field label={tr('Wanted on')}>{(a) => <Input {...a} type="date" min={isoDay()} value={v.wanted_on} onChange={(e) => setV({ ...v, wanted_on: e.target.value })} />}</Field>
        <div className="sm:col-span-2"><SlotPicker service={v.service} field={picked[0]?.id} day={v.wanted_on} value={v.slot} onChange={(slot) => setV({ ...v, slot })} /></div>
      </div>
      {group && <Load q={q} rows={1}>{(rows) => <>
        <p className="mb-2 mt-4 text-mute">{tr('Booked by {0}. Untick any field that doesn\'t need work.', g?.leader)}</p>
        <ul className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">{rows.map((f) => <li key={f.id}><label className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-sunk"><input type="checkbox" className="size-4 accent-(--brand)" checked={!off.has(f.id)} onChange={() => setOff((s) => { const n = new Set(s); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n })} /><span className="flex-1"><strong className="font-semibold">{f.farmer}</strong><span className="block text-sm text-mute">{say(f.name)}</span></span><span className="num text-mute">{tr('{0} ac', num(f.area_acres))}</span></label></li>)}</ul>
        <div className="mt-4 flex items-center justify-between"><p className="text-mute">{tr('{0} fields, {1} acres', picked.length, num(picked.reduce((s, f) => s + f.area_acres, 0), 1))}</p><Button size="lg" disabled={!picked.length} busy={save.isPending} onClick={() => save.mutate({ group_id: Number(group), ...v, field_ids: picked.map((f) => f.id) })}>{tr('Make {0} tickets', picked.length)}</Button></div>
      </>}</Load>}
    </Modal>
  )
}
export const when = (b: BookingRow) => b.planned_start ? `${day(b.planned_start)}, ${clock(b.planned_start)}` : day(b.wanted_on)
