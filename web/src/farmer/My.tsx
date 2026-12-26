import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { BookOpenText, LandPlot, Plus, ReceiptIndianRupee, Smartphone, Ticket, Tractor } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { addDays, api, clock, day, isoDay, money, num } from '@/lib/api'
import { native } from '@/lib/native'
import { signOut, useLive } from '@/lib/session'
import { usePost, type FieldRow, type Slot } from '@/lib/use'
import { Badge, Button, Card, Empty, Field, Input, Load, Modal, Pills, Select, Stat, Stats, STATUS } from '@/ui/kit'
import { Frame } from '@/ui/Frame'
import { SlotName, SlotPicker } from '@/ui/Slot'
import { KhataTable } from '@/office/Farmers'
import { Inside as PhoneApp } from '@/pages/GetApp'
import { say, tr } from '@/lib/tr'

type My = {
  id: number; name: string; village: string; balance: number; acres_per_bigha: number; fields: FieldRow[]; crops: string[]; khata: any[]; services: { code: string; name: string; name_hi: string; unit: string; rate: number }[]
  bookings: { id: number; ticket_no: number; service: string; service_code: string; field: string; status: string; place: number | null; planned_start: string | null; wanted_on: string; slot: Slot; cancel_note: string | null }[]; bills: { id: number; number: string; token: string; issued_on: string; due_on: string; total: number; paid: number }[]
}
const CROP_HI: Record<string, string> = { Soybean: 'सोयाबीन', Wheat: 'गेहूं', Gram: 'चना', Maize: 'मक्का', Garlic: 'लहसुन', Onion: 'प्याज' }

type Tab = 'next' | 'bills' | 'khata' | 'fields' | 'phone'
export default function MyPage() {
  const { t, i18n } = useTranslation(), hi = i18n.language === 'hi', go = useNavigate(), at = useSearch({ strict: false }) as { tab?: Tab; book?: unknown }, tab = at.tab ?? 'next', [box, setBox] = useState<'book' | 'field'>()
  const q = useQuery({ queryKey: ['my'], queryFn: () => api<My>('/my') }), wanted = !!at.book && !!q.data
  const show = (k: Tab) => go({ to: '/my', search: (k === 'next' ? {} : { tab: k }) as never })
  useLive()
  useEffect(() => { if (wanted) { setBox(q.data!.fields.length ? 'book' : 'field'); go({ to: '/my', search: {} as never, replace: true }) } }, [wanted])        // came from "Book a machine" on the home page
  return (
    <Frame value={tab} onPick={show} onOut={signOut} items={[{ key: 'next', name: t('my.next'), icon: Ticket }, { key: 'bills', name: t('my.bills'), icon: ReceiptIndianRupee }, { key: 'khata', name: t('my.khata'), icon: BookOpenText }, { key: 'fields', name: t('my.fields'), icon: LandPlot }, ...(native ? [] : [{ key: 'phone' as const, name: t('my.phone'), icon: Smartphone }])]}>
      <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6">{tab === 'phone' ? <PhoneApp /> : <Load q={q}>{(d) => { const s = (code: string, name?: string) => { const x = d.services.find((y) => y.code === code); return (hi ? x?.name_hi : x?.name) ?? say(name) }, open = d.bookings.filter((b) => ['waiting', 'scheduled', 'in_progress'].includes(b.status)); return <div className="grid gap-4">
        <section className="field-night flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl px-5 py-3"><div><h1 className="text-2xl">{t('my.hello', { name: d.name.split(' ')[0] })}</h1><p className="opacity-90">{say(d.village)}</p></div><div className="flex flex-wrap gap-2.5"><Button look="white" size="lg" icon={Tractor} onClick={() => setBox(d.fields.length ? 'book' : 'field')}>{t(d.fields.length ? 'my.book' : 'my.firstField')}</Button><Link to="/queue"><Button look="glass" size="lg">{t('my.queue')}</Button></Link></div></section>
        {tab === 'next' && <>
          <Stats className="grid-cols-2 max-sm:[&>*:first-child]:col-span-2 sm:grid-cols-3"><Stat label={t('my.due')} value={d.balance} show={money} note={d.balance <= 0 && t('my.noDue')} /><Stat label={t('my.next')} value={open.length} show={String} /><Stat label={t('my.acres')} value={Math.round(d.fields.reduce((x, f) => x + f.area_acres, 0) * 10)} show={(n) => `${num(n / 10, 1)} ${t('my.acre')}`} /></Stats>
          <div className="grid items-start gap-4 lg:grid-cols-[1.7fr_1fr]">
          {d.bookings.length ? <ul className="grid gap-2.5">{d.bookings.map((b) => <li key={b.id}><Card className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"><span className="num grid size-12 place-items-center rounded-xl bg-haldi-soft font-head text-lg font-bold text-haldi-ink" aria-label={`${t('queue.token')} ${b.ticket_no}`}>{b.ticket_no}</span><div className="min-w-0 flex-1"><p className="text-lg font-semibold leading-snug">{s(b.service_code, b.service)}</p><p className="text-mute">{say(b.field)}, {b.planned_start ? `${day(b.planned_start)}, ${clock(b.planned_start)}` : day(b.wanted_on)}{!b.planned_start && b.slot !== 'any' && <>, <SlotName slot={b.slot} /></>}</p>{b.place && <p className="font-medium text-haldi-ink">{b.place === 1 ? t('my.first') : t('my.ahead', { count: b.place - 1 })}</p>}</div><Badge tone={STATUS[b.status][1]}>{t(`status.${b.status}`)}</Badge>{b.status === 'cancelled' && b.cancel_note && <p lang="hi" className="basis-full rounded-xl bg-brick-soft px-3 py-2 text-brick">{b.cancel_note}</p>}</Card></li>)}</ul> : <Card><Empty icon={Ticket} title={t('my.noBookings')}>{t('my.noBookingsNote')}</Empty></Card>}
          <aside className="grid gap-4 max-lg:hidden"><Side title={t('my.bills')} onAll={() => show('bills')} all={t('my.all')} rows={d.bills.slice(0, 3).map((b) => [b.number, day(b.issued_on, true), money(b.total)])} none={t('my.noBills')} /><Side title={t('my.fields')} onAll={() => show('fields')} all={t('my.all')} rows={d.fields.slice(0, 4).map((f) => [say(f.name), '', `${num(f.area_acres)} ${t('my.acre')}`])} none={t('my.addField')} /></aside></div></>}
        {tab === 'bills' && (d.bills.length ? <ul className="grid gap-2.5">{d.bills.map((b) => <li key={b.id}><Card className="flex flex-wrap items-center gap-4 px-4 py-3"><div className="flex-1"><p className="num font-semibold">{b.number}</p><p className="text-mute">{day(b.issued_on, true)}</p></div><p className="num text-right font-head text-lg font-bold">{money(b.total)}<span className="block font-sans text-sm font-medium text-mute">{b.total > b.paid ? `${t('my.due')} ${money(b.total - b.paid)}` : t('my.noDue')}</span></p><Link to="/bill/$token" params={{ token: b.token }}><Button look={b.total > b.paid ? 'main' : 'soft'}>{t(b.total > b.paid ? 'pay.short' : 'my.view')}</Button></Link></Card></li>)}</ul> : <Card><Empty icon={ReceiptIndianRupee} title={t('my.noBills')} /></Card>)}
        {tab === 'khata' && <KhataTable rows={d.khata} />}
        {tab === 'fields' && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{d.fields.map((f) => <Card key={f.id} className="px-4 py-3"><p className="font-semibold">{say(f.name)}</p><p className="num text-mute">{num(f.area_acres)} {t('my.acre')}{f.entered_unit === 'bigha' && ` (${num(f.entered_value ?? 0)} ${t('my.bigha')})`}</p></Card>)}<button onClick={() => setBox('field')} className="flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 border-dashed font-semibold text-mute hover:border-brand hover:text-brand"><Plus className="size-5" />{t('my.addField')}</button></div>}
        <Book open={box === 'book'} onClose={() => setBox(undefined)} d={d} name={s} onAdd={() => setBox('field')} /><AddField open={box === 'field'} onClose={() => setBox(undefined)} d={d} />
      </div> }}</Load>}</main>
    </Frame>
  )
}

/** A short list beside the bookings on a wide screen. The menu has the full page. */
const Side = ({ title, rows, none, all, onAll }: { title: string; rows: [string, string, string][]; none: string; all: string; onAll: () => void }) => (
  <Card><div className="flex items-center justify-between border-b px-4 py-2"><h2 className="text-lg">{title}</h2><button onClick={onAll} aria-label={`${title}: ${all}`} className="rounded font-semibold text-brand hover:underline">{all}</button></div>
    {rows.length ? <ul className="divide-y px-4">{rows.map(([name, note, end], i) => <li key={i} className="flex items-center justify-between gap-3 py-2"><span className="num min-w-0"><span className="block truncate font-medium">{name}</span>{note && <span className="block text-sm text-mute">{note}</span>}</span><span className="num shrink-0 font-semibold">{end}</span></li>)}</ul> : <p className="px-4 py-3 text-mute">{none}</p>}</Card>
)

function Book({ open, onClose, d, name, onAdd }: { open: boolean; onClose: () => void; d: My; name: (c: string) => string | undefined; onAdd: () => void }) {
  const { t, i18n } = useTranslation(), min = isoDay(), [v, setV] = useState({ field_id: '', service: '', crop: '', wanted_on: addDays(min, 1), slot: 'any' as Slot }), [tried, setTried] = useState(false), field = v.field_id || String(d.fields[0]?.id ?? ''), set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  const save = usePost('/my/bookings', (r: any) => t('my.booked', { t: r.ticket_no }), onClose), s = d.services.find((x) => x.code === v.service)
  return <Modal open={open} onClose={onClose} title={t('my.book')} wide><form className="grid gap-4" noValidate onSubmit={(e) => { e.preventDefault(); if (s && v.crop && v.wanted_on >= min) save.mutate({ farmer_id: d.id, ...v, field_id: Number(field) }); else setTried(true) }}>
    <fieldset><legend className="mb-1 font-semibold">{t('my.machine')}</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{d.services.map((x) => <label key={x.code} className="cursor-pointer rounded-xl border px-3 py-2 has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:outline-2"><input type="radio" name="service" required className="sr-only" value={x.code} checked={v.service === x.code} onChange={set('service')} /><span className="block font-semibold leading-tight">{name(x.code)}</span><span className="num text-sm text-mute">{money(x.rate)} / {x.unit === 'hour' ? t('my.hour') : t('my.acre')}</span></label>)}</div>{tried && !s && <p className="mt-1 text-sm text-brick" role="alert">{tr('Choose a machine')}</p>}</fieldset>
    <div className="grid gap-4 sm:grid-cols-3"><Field label={t('my.field')}>{(a) => <Select {...a} value={field} onChange={(e) => e.target.value === 'new' ? onAdd() : set('field_id')(e)}>{d.fields.map((f) => <option key={f.id} value={f.id}>{say(f.name)}, {num(f.area_acres)} {t('my.acre')}</option>)}<option value="new">{t('my.addField')}</option></Select>}</Field>
      <Field label={t('my.crop')} error={tried && !v.crop ? tr('Choose the crop') : undefined}>{(a) => <Select {...a} required value={v.crop} onChange={set('crop')}><option value="">{tr('Choose')}</option>{d.crops.map((c) => <option key={c} value={c}>{i18n.language === 'hi' ? CROP_HI[c] ?? c : c}</option>)}</Select>}</Field><Field label={t('my.when')} error={tried && !(v.wanted_on >= min) ? tr('Choose today or later') : undefined}>{(a) => <Input {...a} type="date" required min={min} value={v.wanted_on} onChange={set('wanted_on')} />}</Field></div>
    <SlotPicker service={v.service} field={field} day={v.wanted_on} value={v.slot} onChange={(slot) => setV({ ...v, slot })} />
    <Button type="submit" size="lg" busy={save.isPending}>{t('my.confirm')}</Button></form></Modal>
}
function AddField({ open, onClose, d }: { open: boolean; onClose: () => void; d: My }) {
  const { t } = useTranslation(), [name, setName] = useState(''), [value, setValue] = useState(''), [unit, setUnit] = useState('bigha'), save = usePost('/my/fields', undefined, () => { setName(''); setValue(''); onClose() })
  return <Modal open={open} onClose={onClose} title={t('my.addField')} note={t('my.one', { village: d.village, n: d.acres_per_bigha })}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ name, value: Number(value), unit }) }}><Field label={t('my.name')}>{(a) => <Input {...a} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field><div className="flex items-end gap-3"><Field label={t('my.size')} className="flex-1">{(a) => <Input {...a} required inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))} />}</Field><Pills label={t('my.size')} value={unit} onChange={setUnit} options={[['bigha', t('my.bigha')], ['acre', t('my.acre')]]} /></div><Button type="submit" size="lg" busy={save.isPending} disabled={!name.trim() || !(Number(value) > 0)}>{t('my.save')}</Button></form></Modal>
}
