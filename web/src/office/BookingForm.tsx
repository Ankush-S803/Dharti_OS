import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Phone, Plus, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { addDays, api, isoDay, money, num } from '@/lib/api'
import { usePost, useSlow, type FarmerRow, lookupsQuery, type FieldRow, type Slot } from '@/lib/use'
import { Button, Field, Input, Modal, SearchBox, Select } from '@/ui/kit'
import { SlotPicker } from '@/ui/Slot'
import { say, tr, trx } from '@/lib/tr'

export const useLookups = () => useQuery(lookupsQuery)
export type Prefill = { request_id?: number; farmer?: { id: number; name: string } | null; phone?: string; service?: string; crop?: string | null; wanted_on?: string | null; area_value?: number | null; area_unit?: string | null; parent_id?: number }

const FarmerSchema = z.object({ name: z.string().trim().min(2, 'Enter the full name').max(60), phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'), village_id: z.string().min(1, 'Choose the village'), group_id: z.string(), crop_sale_on: z.string() })
export function FarmerForm({ first, id, onDone }: { first?: Partial<z.infer<typeof FarmerSchema>>; id?: number; onDone: (f: FarmerRow) => void }) {
  const look = useLookups().data
  const f = useForm({ resolver: zodResolver(FarmerSchema), defaultValues: { name: '', phone: '', village_id: '', group_id: '', crop_sale_on: '', ...first } }), e = f.formState.errors
  useEffect(() => { if (look && first?.village_id) f.setValue('village_id', first.village_id); if (look && first?.group_id) f.setValue('group_id', first.group_id) }, [look])
  const save = usePost<FarmerRow>(id ? `/farmers/${id}` : '/farmers', tr('Farmer saved'), onDone)
  const [busy, setBusy] = useState(false)
  const send = async (v: z.infer<typeof FarmerSchema>) => {
    const body = { name: v.name, phone: v.phone, village_id: Number(v.village_id), group_id: v.group_id ? Number(v.group_id) : null, crop_sale_on: v.crop_sale_on || null }
    if (!id) return save.mutate(body)
    setBusy(true)
    try { onDone(await api(`/farmers/${id}`, body, 'PATCH')) } catch (x: any) { f.setError('phone', { message: x.message }) } finally { setBusy(false) }
  }
  return (
    <form noValidate onSubmit={f.handleSubmit(send)} className="grid gap-4 sm:grid-cols-2">
      <Field label={tr('Full name')} error={e.name?.message}>{(a) => <Input {...a} {...f.register('name')} icon={UserRound} />}</Field>
      <Field label={tr('Mobile number')} error={e.phone?.message}>{(a) => <Input {...a} {...f.register('phone')} icon={Phone} inputMode="numeric" maxLength={10} />}</Field>
      <Field label={tr('Village')} error={e.village_id?.message}>{(a) => <Select {...a} {...f.register('village_id')}><option value="">{tr('Choose')}</option>{look?.villages.map((v) => <option key={v.id} value={v.id}>{say(v.name)}</option>)}</Select>}</Field>
      <Field label={tr('Group')} hint={tr('A group can book together. The rate and the queue are the same for all.')}>{(a) => <Select {...a} {...f.register('group_id')}><option value="">{tr('No group')}</option>{look?.groups.map((g) => <option key={g.id} value={g.id}>{say(g.name)}</option>)}</Select>}</Field>
      <Field label={tr('Sells crop on')} hint={tr('Bills wait until this date')} className="sm:col-span-2">{(a) => <Input {...a} {...f.register('crop_sale_on')} type="date" />}</Field>
      <Button type="submit" busy={save.isPending || busy} className="sm:col-span-2">{tr('Save farmer')}</Button>
    </form>
  )
}

export function FieldForm({ farmerId, bigha, village, first, onDone }: { farmerId: number; bigha: number; village: string; first?: { value?: number | null; unit?: string | null }; onDone: (f: FieldRow) => void }) {
  const [name, setName] = useState(''), [value, setValue] = useState(first?.value ? String(first.value) : ''), [unit, setUnit] = useState(first?.unit ?? 'bigha'), [bad, setBad] = useState(false)
  const save = usePost<FieldRow>(`/farmers/${farmerId}/fields`, tr('Field saved'), onDone), n = Number(value), good = name.trim() && n > 0
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (good) save.mutate({ name, value: n, unit }); else setBad(true) }} className="grid gap-3 rounded-2xl bg-sunk p-4 sm:grid-cols-[1.4fr_1fr_1fr]">
      <Field label={tr('Field name')} error={bad && !name.trim() ? tr('Give it a name') : undefined}>{(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Kuan wala khet')} maxLength={80} />}</Field>
      <Field label={tr('Size')} error={bad && !(n > 0) ? tr('Enter the size') : undefined}>{(a) => <Input {...a} value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" />}</Field>
      <Field label={tr('Unit')}>{(a) => <Select {...a} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="bigha">{tr('Bigha')}</option><option value="acre">{tr('Acre')}</option></Select>}</Field>
      <p className="text-sm text-mute sm:col-span-2">{tr('In {0}, 1 bigha is {1} acre{2}.', village, bigha, n > 0 && unit === 'bigha' && tr(', so this field is {0} acres', num(n * bigha)))}</p>
      <Button type="submit" size="sm" busy={save.isPending} className="sm:justify-self-end">{tr('Save field')}</Button>
    </form>
  )
}

export function FarmerPicker({ onPick }: { onPick: (f: FarmerRow) => void }) {
  const [q, setQ] = useState(''), slow = useSlow(q)
  const found = useQuery({ queryKey: ['farmers', slow, 'pick'], queryFn: () => api<{ rows: FarmerRow[] }>(`/farmers?q=${encodeURIComponent(slow)}`), enabled: slow.trim().length > 1 })
  return (
    <div><SearchBox label={tr('Search by name or mobile number')} value={q} onChange={setQ} />
      <ul className="mt-2 max-h-64 divide-y overflow-y-auto">{found.data?.rows.slice(0, 8).map((f) => <li key={f.id}><button type="button" onClick={() => onPick(f)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-sunk"><span><strong>{say(f.name)}</strong> <span className="text-mute">{say(f.village)}</span></span><span className="num text-mute">{f.phone}</span></button></li>)}</ul>
      {found.data && !found.data.rows.length && <p className="px-3 py-4 text-mute">{tr('No farmer matches. Check the number, or add a new farmer.')}</p>}
    </div>
  )
}

export function BookingForm({ open, onClose, first }: { open: boolean; onClose: () => void; first?: Prefill }) {
  return <Modal open={open} onClose={onClose} title={tr('New booking')} note={tr('The farmer gets a ticket at once.')} wide>{open && <Inside first={first} onClose={onClose} />}</Modal>
}

function Inside({ first, onClose }: { first?: Prefill; onClose: () => void }) {
  const look = useLookups().data, [farmerId, setFarmerId] = useState(first?.farmer?.id), [fresh, setFresh] = useState(!!first?.phone && !first.farmer), [addField, setAddField] = useState(false)
  const farmer = useQuery({ queryKey: ['farmers', 'one', String(farmerId)], queryFn: () => api<any>(`/farmers/${farmerId}`), enabled: !!farmerId }).data
  const known = look?.services.some((s) => s.code === first?.service), min = isoDay()
  const [v, setV] = useState({ field_id: '', service: known || !look ? first?.service ?? '' : '', crop: first?.crop ?? '', wanted_on: first?.wanted_on && first.wanted_on >= min ? first.wanted_on : addDays(min, 1), note: '', slot: 'any' as Slot }), [tried, setTried] = useState(false)
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }))
  useEffect(() => { if (farmer?.fields.length === 1 && !v.field_id) setV((x) => ({ ...x, field_id: String(farmer.fields[0].id) })) }, [farmer])
  const save = usePost('/bookings', (b: any) => tr('Booked. Ticket {0} for {1}', b.ticket_no, b.farmer), onClose)
  if (fresh) return <><FarmerForm first={{ phone: first?.phone ?? '' }} onDone={(f) => { setFarmerId(f.id); setFresh(false); setAddField(true) }} /><Button look="plain" className="mt-3" onClick={() => setFresh(false)}>{tr('Search saved farmers instead')}</Button></>
  if (!farmerId) return <><FarmerPicker onPick={(f) => setFarmerId(f.id)} /><Button look="soft" icon={Plus} className="mt-3" onClick={() => setFresh(true)}>{tr('New farmer')}</Button></>
  if (!farmer || !look) return <div className="skeleton h-56 rounded-2xl" />
  const service = look.services.find((s) => s.code === v.service), field: FieldRow | undefined = farmer.fields.find((f: FieldRow) => String(f.id) === v.field_id), group = look.groups.find((g) => g.id === farmer.group_id)
  const ok = field && service && v.crop && v.wanted_on >= min
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between rounded-2xl bg-brand-soft px-4 py-3"><div><p className="font-semibold">{say(farmer.name)}, {say(farmer.village)}</p><p className="text-sm text-mute">{farmer.phone}{group && `, ${say(group.name)}`}</p></div>{!first?.farmer && <Button look="plain" size="sm" onClick={() => setFarmerId(undefined)}>{tr('Change')}</Button>}</div>
      <form noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (ok) save.mutate({ farmer_id: farmer.id, field_id: field.id, service: v.service, crop: v.crop, wanted_on: v.wanted_on, slot: v.slot, note: v.note || null, request_id: first?.request_id, parent_id: first?.parent_id }) }} className="grid gap-4 sm:grid-cols-2">
        <Field label={tr('Field')} error={tried && !field ? tr('Choose a field') : undefined} hint={first?.area_value ? tr('The message says {0} {1}', first.area_value, first.area_unit) : undefined}>{(a) => <Select {...a} value={v.field_id} onChange={(e) => e.target.value === 'new' ? setAddField(true) : set('field_id')(e)}><option value="">{tr('Choose')}</option>{farmer.fields.map((f: FieldRow) => <option key={f.id} value={f.id}>{tr('{0}, {1} acres', f.name, num(f.area_acres))}</option>)}<option value="new">{tr('Add a new field')}</option></Select>}</Field>
        <Field label={tr('Machine')} error={tried && !service ? tr('Choose a machine') : undefined}>{(a) => <Select {...a} value={v.service} onChange={set('service')}><option value="">{tr('Choose')}</option>{look.services.map((s) => <option key={s.code} value={s.code}>{say(s.name)}, {money(s.rate)} / {say(s.unit)}</option>)}</Select>}</Field>
        <Field label={tr('Crop')} error={tried && !v.crop ? tr('Choose the crop') : undefined}>{(a) => <Select {...a} value={v.crop} onChange={set('crop')}><option value="">{tr('Choose')}</option>{look.crops.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field label={tr('Wanted on')} error={v.wanted_on < min ? tr('Choose today or later') : undefined}>{(a) => <Input {...a} type="date" min={min} value={v.wanted_on} onChange={set('wanted_on')} />}</Field>
        <div className="sm:col-span-2"><SlotPicker service={v.service} field={field?.id} day={v.wanted_on} value={v.slot} onChange={(slot) => setV((x) => ({ ...x, slot }))} /></div>
        <Field label={tr('Note')} className="sm:col-span-2">{(a) => <Input {...a} value={v.note} onChange={set('note')} maxLength={300} placeholder={tr('Anything the operator should know')} />}</Field>
        <p className="self-center text-mute">{field && service && (service.unit === 'acre' ? <>{trx('About {0} for {1} acres', <strong className="text-ink">{money(Math.round(field.area_acres * service.rate))}</strong>, num(field.area_acres))}</> : tr('Billed by engine hours'))}</p>
        <Button type="submit" busy={save.isPending} size="lg">{tr('Book and send ticket')}</Button>
      </form>
      {addField && <FieldForm farmerId={farmer.id} bigha={farmer.acres_per_bigha} village={farmer.village} first={{ value: first?.area_value, unit: first?.area_unit }} onDone={(f) => { setV((x) => ({ ...x, field_id: String(f.id) })); setAddField(false) }} />}
    </div>
  )
}
