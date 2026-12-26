import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowLeft, KeyRound, MapPinned, Pencil, Phone, Plus, Undo2, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { api, clock, day, money, num } from '@/lib/api'
import { usePost, useSlow, type FarmerRow, type FieldRow } from '@/lib/use'
import { Badge, Button, Card, cn, Empty, Field, Input, Load, Modal, PageHead, Pager, Pills, SearchBox, Select, Status, Table } from '@/ui/kit'
import { MapView, type Pin } from '@/ui/MapView'
import { SlotName } from '@/ui/Slot'
import { BookingForm, FarmerForm, FieldForm, useLookups } from './BookingForm'
import { say, tr, trx } from '@/lib/tr'

export function Farmers() {
  const [text, setText] = useState(''), [village, setVillage] = useState(''), [page, setPage] = useState(1), [add, setAdd] = useState(false), [group, setGroup] = useState(false), slow = useSlow(text), look = useLookups().data, go = useNavigate()
  const q = useQuery({ queryKey: ['farmers', slow, village, page], queryFn: () => api<{ total: number; rows: FarmerRow[] }>(`/farmers?q=${encodeURIComponent(slow)}&page=${page}${village ? `&village_id=${village}` : ''}`), placeholderData: (old) => old })
  return (
    <>
      <PageHead title={tr('Farmers')} note={q.data && tr(slow || village ? '{0} match' : '{0} saved', q.data.total.toLocaleString('en-IN'))}><Button look="soft" icon={Users} onClick={() => setGroup(true)}>{tr('New group')}</Button><Button icon={Plus} onClick={() => setAdd(true)}>{tr('Add farmer')}</Button></PageHead>
      <div className="mb-4 flex flex-wrap gap-3"><SearchBox label={tr('Name or mobile number')} value={text} onChange={(v) => { setText(v); setPage(1) }} /><Select aria-label={tr('Village')} className="w-52" value={village} onChange={(e) => { setVillage(e.target.value); setPage(1) }}><option value="">{tr('All villages')}</option>{look?.villages.map((v) => <option key={v.id} value={v.id}>{say(v.name)}</option>)}</Select></div>
      <Table busy={q.isPending} head={[tr('Farmer'), tr('Village'), tr('Mobile'), tr('Land'), tr('To pay')]} empty={<Empty icon={Users} title={tr('No farmer matches')}>{tr('Try fewer letters, or add a new farmer.')}</Empty>}>
        {(q.data?.rows ?? []).map((f) => <tr key={f.id} className="cursor-pointer" onClick={() => go({ to: '/app/farmers/$id', params: { id: String(f.id) } })}><td><Link to="/app/farmers/$id" params={{ id: String(f.id) }} className="font-semibold hover:underline">{say(f.name)}</Link>{f.group && <p className="text-sm text-mute">{say(f.group)}</p>}</td><td>{say(f.village)}</td><td className="num">{f.phone}</td><td className="num">{trx('{0} acres{1}', num(f.acres, 1), <span className="ml-1 text-mute">{tr('in {0}', f.fields)}</span>)}</td><td className={cn('num font-semibold', !f.dues && 'font-normal text-mute')}>{f.dues ? money(f.dues) : tr('Nothing')}</td></tr>)}
      </Table>
      <Pager page={page} total={q.data?.total ?? 0} onPage={setPage} />
      <NewGroup open={group} onClose={() => setGroup(false)} />
      <Modal open={add} onClose={() => setAdd(false)} title={tr('Add a farmer')}><FarmerForm onDone={(f) => { setAdd(false); go({ to: '/app/farmers/$id', params: { id: String(f.id) } }) }} /></Modal>
    </>
  )
}

function NewGroup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [v, setV] = useState({ name: '', leader: '' }), save = usePost('/groups', tr('Group saved. Choose it when you add or edit a farmer.'), () => { setV({ name: '', leader: '' }); onClose() })
  const box = (k: 'name' | 'leader', name: string) => <Field label={name}>{(a) => <Input {...a} required minLength={2} maxLength={80} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</Field>
  return <Modal open={open} onClose={onClose} title={tr('New group')} note={tr('A group can book for all its families at once.')}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(v) }}>{box('name', tr('Name of the group'))}{box('leader', tr('Who leads it?'))}<Button type="submit" busy={save.isPending}>{tr('Save group')}</Button></form></Modal>
}
function GiveLogin({ f, open, onClose }: { f: any; open: boolean; onClose: () => void }) {
  const [p, setP] = useState(''), save = usePost<{ login_id: string }>(`/farmers/${f.id}/login`, (r) => tr('Login ready: {0}', r.login_id), () => { setP(''); onClose() })
  return <Modal open={open} onClose={onClose} title={f.login_id ? tr('New password for {0}', f.name) : tr('Give {0} a login', f.name)} note={tr('They sign in with {0} and this password.', f.login_id ? tr('{0} or {1}', f.login_id, f.phone) : f.phone)}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ password: p }) }}><Field label={tr('Password')} hint={tr('At least 8 characters')}>{(a) => <Input {...a} type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={p} onChange={(e) => setP(e.target.value)} />}</Field><Button type="submit" busy={save.isPending} disabled={p.length < 8}>{tr('Set password')}</Button></form></Modal>
}

type Khata = { id: number; at: string; note: string; debit: number; credit: number; balance: number }
export function KhataTable({ rows }: { rows: Khata[] }) {
  return <Table head={[tr('Date'), tr('Entry'), tr('Bill'), tr('Paid'), tr('Balance')]} empty={<Empty icon={Users} title={tr('No entries yet')}>{tr('Bills and payments are written here by themselves.')}</Empty>}>{rows.map((k) => <tr key={k.id} className="num"><td className="whitespace-nowrap">{day(k.at, true)}</td><td>{say(k.note)}</td><td>{k.debit ? money(k.debit) : ''}</td><td className="text-brand">{k.credit ? money(k.credit) : ''}</td><td className="font-semibold">{money(k.balance)}</td></tr>)}</Table>
}

export function FarmerPage() {
  const { id } = useParams({ strict: false }) as { id: string }, [tab, setTab] = useState<'bookings' | 'bills' | 'khata' | 'messages'>('bookings'), [edit, setEdit] = useState(false), [book, setBook] = useState(false), [field, setField] = useState<'type' | 'draw'>(), [login, setLogin] = useState(false)
  const q = useQuery({ queryKey: ['farmers', 'one', id], queryFn: () => api<any>(`/farmers/${id}`) })
  return (
    <Load q={q}>{(f) => <>
      <PageHead back={<Link to="/app/farmers" className="mb-1 inline-flex items-center gap-1 text-mute hover:text-ink"><ArrowLeft className="size-4" />{tr('Farmers')}</Link>} title={say(f.name)} note={`${say(f.village)}${f.group ? `, ${say(f.group)}` : ''}${f.crop_sale_on ? tr('. Sells crop on {0}', day(f.crop_sale_on)) : ''}`}>
        <a href={`tel:${f.phone}`}><Button look="soft" icon={Phone}>{f.phone}</Button></a><Button look="soft" icon={Pencil} onClick={() => setEdit(true)}>{tr('Edit')}</Button><Button look="soft" icon={KeyRound} onClick={() => setLogin(true)}>{f.login_id ?? tr('Give a login')}</Button><Button icon={Plus} onClick={() => setBook(true)}>{tr('Book')}</Button></PageHead>
      <div className="mb-4 grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className={cn('p-5', f.balance > 0 && 'border-haldi')}><p className="text-mute">{tr('Khata balance')}</p><p className="font-head text-3xl font-bold">{money(f.balance)}</p><p className="text-sm text-mute">{f.balance > 0 ? tr('to be paid by the farmer') : tr('All paid')}</p>{f.tools.length > 0 && <div className="mt-3 border-t pt-3"><p className="text-mute">{tr('Has with them')}</p>{f.tools.map((t: any) => <p key={t.code} className="font-medium">{tr('{0}, due {1}', t.code, day(t.due_on))}</p>)}</div>}</Card>
        <Card className="p-5"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">{tr('Fields')}</h2><div className="flex gap-2"><Button look="soft" size="sm" icon={Plus} onClick={() => setField('type')}>{tr('Type the size')}</Button><Button look="soft" size="sm" icon={MapPinned} onClick={() => setField('draw')}>{tr('Draw on the map')}</Button></div></div>
          <ul className="grid gap-2 sm:grid-cols-2">{f.fields.map((x: FieldRow) => <li key={x.id} className="rounded-xl bg-sunk px-4 py-2.5"><p className="font-semibold">{say(x.name)}</p><p className="num text-sm text-mute">{tr('{0} acres{1}', num(x.area_acres), x.source === 'map' ? tr(', measured on the map') : x.entered_unit === 'bigha' ? ` (${num(x.entered_value ?? 0)} ${tr('bigha')})` : '')}</p></li>)}</ul>{!f.fields.length && <p className="text-mute">{tr('No fields yet. Add one to make a booking.')}</p>}</Card>
      </div>
      <div className="mb-3"><Pills label={tr('Show')} value={tab} onChange={setTab} options={[['bookings', tr('Bookings')], ['bills', tr('Bills')], ['khata', tr('Khata')], ['messages', tr('Messages')]]} /></div>
      {tab === 'bookings' && <Table head={[tr('Ticket'), tr('Machine'), tr('Field'), tr('When'), tr('Status')]} empty={<Empty icon={Users} title={tr('No bookings yet')} />}>{f.bookings.map((b: any) => <tr key={b.id}><td className="num font-bold">{b.ticket_no}</td><td>{say(b.service)}<p className="text-sm text-mute">{say(b.crop)}</p></td><td>{say(b.field)}</td><td className="num">{b.planned_start ? `${day(b.planned_start)}, ${clock(b.planned_start)}` : day(b.wanted_on)}{b.slot !== 'any' && <p className="text-sm text-mute"><SlotName slot={b.slot} /></p>}</td><td><Status is={b.status} />{b.cancel_note && <p lang="hi" className="mt-1 max-w-72 text-sm text-mute">{b.cancel_note}</p>}</td></tr>)}</Table>}
      {tab === 'bills' && <Table head={[tr('Bill'), tr('Date'), tr('Due'), tr('Total'), tr('Left')]} empty={<Empty icon={Users} title={tr('No bills yet')} />}>{f.bills.map((b: any) => <tr key={b.id} className="num"><td><Link to="/app/bills/$id" params={{ id: String(b.id) }} className="font-semibold hover:underline">{b.number}</Link></td><td>{day(b.issued_on)}</td><td>{day(b.due_on)}</td><td>{money(b.total)}</td><td>{b.total > b.paid ? <strong>{money(b.total - b.paid)}</strong> : <Badge tone="good">{tr('Paid')}</Badge>}</td></tr>)}</Table>}
      {tab === 'khata' && <KhataTable rows={f.khata} />}
      {tab === 'messages' && <Card className="p-5">{f.messages.length ? <ul className="grid gap-3">{f.messages.map((m: any) => <li key={m.id} className="max-w-xl rounded-2xl rounded-tl-sm bg-brand-soft px-4 py-2.5"><p lang="hi" className="whitespace-pre-line">{m.body}</p><p className="mt-1 text-sm text-mute">{day(m.at)}, {clock(m.at)}</p></li>)}</ul> : <p className="text-mute">{tr('No messages sent yet.')}</p>}</Card>}
      <GiveLogin f={f} open={login} onClose={() => setLogin(false)} />
      <Modal open={edit} onClose={() => setEdit(false)} title={tr('Edit farmer')}><FarmerForm id={f.id} first={{ name: f.name, phone: f.phone, village_id: String(f.village_id), group_id: f.group_id ? String(f.group_id) : '', crop_sale_on: f.crop_sale_on ?? '' }} onDone={() => { setEdit(false); q.refetch() }} /></Modal>
      <Modal open={field === 'type'} onClose={() => setField(undefined)} title={tr('Add a field')} wide><FieldForm farmerId={f.id} bigha={f.acres_per_bigha} village={f.village} onDone={() => setField(undefined)} /></Modal>
      <Modal open={field === 'draw'} onClose={() => setField(undefined)} title={tr('Draw the field')} note={tr('Click each corner on the map. The database works out the area.')} wide><Draw farmer={f} onDone={() => setField(undefined)} /></Modal>
      <BookingForm open={book} onClose={() => setBook(false)} first={{ farmer: { id: f.id, name: f.name } }} />
    </>}</Load>
  )
}

/** Same sum as PostGIS to within a few tenths of a percent; the saved area always comes from the server. */
export function acresOf(p: [number, number][]) {
  if (p.length < 3) return 0
  const R = 6371008.8, r = Math.PI / 180, k = Math.cos((p.reduce((s, x) => s + x[1], 0) / p.length) * r)
  const xy = p.map(([lng, lat]) => [(lng - p[0][0]) * r * R * k, (lat - p[0][1]) * r * R])
  return Math.abs(xy.reduce((s, [x, y], i) => { const [a, b] = xy[(i + 1) % xy.length]; return s + x * b - a * y }, 0)) / 2 / 4046.8564224
}

function Draw({ farmer, onDone }: { farmer: any; onDone: () => void }) {
  const [points, setPoints] = useState<[number, number][]>([]), [name, setName] = useState(''), save = usePost<FieldRow>(`/farmers/${farmer.id}/fields`, (r) => tr('Saved: {0} acres', num(r.area_acres)), onDone)
  const pins = useMemo<Pin[]>(() => points.map((p, i) => ({ id: i, lng: p[0], lat: p[1], size: 16, color: '#e0a100', label: tr('Corner {0}', i + 1) })), [points])
  const shapes = useMemo<GeoJSON.FeatureCollection>(() => ({ type: 'FeatureCollection', features: points.length > 1 ? [{ type: 'Feature', properties: {}, geometry: points.length > 2 ? { type: 'Polygon', coordinates: [[...points, points[0]]] } : { type: 'LineString', coordinates: points } }] : [] }), [points])
  return (
    <div className="grid gap-4">
      <MapView className="h-80 border" center={[farmer.lng, farmer.lat]} zoom={15.5} pins={pins} shapes={shapes} onClick={(lng, lat) => setPoints((p) => [...p, [lng, lat]])} />
      <div className="flex flex-wrap items-end gap-3"><Field label={tr('Field name')} className="min-w-52 flex-1">{(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}</Field><p className="num pb-2 font-head text-xl font-bold">{points.length < 3 ? tr('{0} of 3 corners', points.length) : tr('About {0} acres', num(acresOf(points)))}</p><Button look="soft" icon={Undo2} disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>{tr('Undo')}</Button><Button disabled={points.length < 3 || !name.trim()} busy={save.isPending} onClick={() => save.mutate({ name, boundary: points })}>{tr('Save field')}</Button></div>
    </div>
  )
}
