import { useQuery } from '@tanstack/react-query'
import { BellRing, Droplets, Plus, SprayCan, Undo2, Wrench } from 'lucide-react'
import { useState } from 'react'
import { api, day, money } from '@/lib/api'
import { usePost, useSave, type FarmerRow } from '@/lib/use'
import { Badge, Button, Card, cn, Empty, Field, Input, Load, Modal, PageHead, Select, Table } from '@/ui/kit'
import { FarmerPicker } from './BookingForm'
import { say, tr } from '@/lib/tr'

type Tool = { id: number; code: string; kind: string; condition: string; status: string }
type Loan = { id: number; code: string; farmer: string; phone: string; village: string; out_on: string; due_on: string; late_days: number; condition_out: string; day_rate: number; deposit: number; rent_so_far: number }
type Data = { tools: Tool[]; loans: Loan[]; day_rate: number; deposit: number }

export default function Tools() {
  const q = useQuery({ queryKey: ['tools'], queryFn: () => api<Data>('/tools') }), [out, setOut] = useState<Tool>(), [back, setBack] = useState<Loan>(), [add, setAdd] = useState(false)
  const remind = useSave((id: number) => api(`/loans/${id}/remind`, {}), tr('Reminder sent')), repaired = useSave((id: number) => api(`/tools/${id}/repaired`, {}), tr('Back in the store'))
  return (
    <>
      <PageHead title={tr('Small tools')} note={q.data && tr('{0} a day, {1} deposit. Late days are added to the bill by themselves.', money(q.data.day_rate), money(q.data.deposit))}><Button icon={Plus} onClick={() => setAdd(true)}>{tr('Add tools')}</Button></PageHead>
      <Load q={q}>{(d) => <div className="grid gap-5">
        <section><h2 className="mb-2 text-lg">{tr('Out with farmers')}</h2><Table head={[tr('Tool'), tr('Farmer'), tr('Due back'), tr('Rent so far'), '']} empty={<Empty icon={SprayCan} title={tr('Everything is in the store')}>{tr('Tools you give out will show here.')}</Empty>}>{d.loans.map((x) => <tr key={x.id}><td className="font-semibold">{say(x.code)}</td><td>{x.farmer}<p className="text-sm text-mute">{say(x.village)}, {x.phone}</p></td><td className="whitespace-nowrap">{day(x.due_on)}<p>{x.late_days > 0 ? <Badge tone="bad">{tr('{0} {1} late', x.late_days, x.late_days === 1 ? 'day' : 'days')}</Badge> : <Badge tone="good">{tr('On time')}</Badge>}</p></td><td className="num font-semibold">{money(x.rent_so_far)}</td><td><div className="flex justify-end gap-2">{x.late_days > 0 && <Button look="soft" size="sm" icon={BellRing} busy={remind.isPending && remind.variables === x.id} onClick={() => remind.mutate(x.id)}>{tr('Remind')}</Button>}<Button size="sm" icon={Undo2} onClick={() => setBack(x)}>{tr('Take back')}</Button></div></td></tr>)}</Table></section>
        <section><h2 className="mb-2 text-lg">{tr('Store')}</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{d.tools.map((t) => { const Icon = t.kind === 'water_pump' ? Droplets : t.kind === 'battery_sprayer' ? SprayCan : Wrench; return <Card key={t.id} className={cn('flex items-center gap-3 px-3.5 py-3', t.status !== 'in_store' && 'bg-sunk shadow-none')}><Icon className="size-6 text-brand" /><div className="flex-1"><p className="font-semibold">{say(t.code)}</p><p className="text-sm text-mute">{t.status === 'in_store' ? tr('In store, {0}', t.condition) : t.status === 'out' ? tr('With a farmer') : tr('Needs repair')}</p></div>{t.status === 'in_store' ? <Button size="sm" look="soft" onClick={() => setOut(t)}>{tr('Give out')}</Button> : t.status === 'repair' && <Button size="sm" look="soft" onClick={() => repaired.mutate(t.id)}>{tr('Repaired')}</Button>}</Card> })}</div></section>
        <GiveOut key={`o${out?.id}`} tool={out} d={d} onClose={() => setOut(undefined)} /><TakeBack key={`b${back?.id}`} loan={back} onClose={() => setBack(undefined)} /><AddTools open={add} onClose={() => setAdd(false)} kinds={[...new Set(d.tools.map((x) => x.kind))]} />
      </div>}</Load>
    </>
  )
}
const label = (kind: string) => kind[0].toUpperCase() + kind.slice(1).replaceAll('_', ' ')
function AddTools({ open, onClose, kinds }: { open: boolean; onClose: () => void; kinds: string[] }) {
  const all = [...new Set(['battery_sprayer', 'water_pump', ...kinds])], [kind, setKind] = useState('battery_sprayer'), [name, setName] = useState(''), [count, setCount] = useState('1'), n = Number(count)
  const save = usePost<{ codes: string[] }>('/tools', (r) => r.codes.length === 1 ? tr('{0} is in the store', r.codes[0]) : tr('{0} to {1} are in the store', r.codes[0], r.codes.at(-1)), () => { setName(''); setCount('1'); onClose() }), what = kind === 'new' ? name.trim() : label(kind)
  return <Modal open={open} onClose={onClose} title={tr('Add tools')} note={tr('Each one gets its own number, so you always know who has which.')}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ kind: what, count: n }) }}>
    <Field label={tr('Kind')}>{(a) => <Select {...a} value={kind} onChange={(e) => setKind(e.target.value)}>{all.map((k) => <option key={k} value={k}>{say(label(k))}</option>)}<option value="new">{tr('A new kind of tool')}</option></Select>}</Field>
    <Field label={tr('How many?')}>{(a) => <Input {...a} required inputMode="numeric" maxLength={2} value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} />}</Field>
    {kind === 'new' && <Field label={tr('Name of the tool')} hint={tr('In English letters, for example Brush cutter')} className="sm:col-span-2">{(a) => <Input {...a} required minLength={2} maxLength={36} value={name} onChange={(e) => setName(e.target.value)} />}</Field>}
    <Button type="submit" busy={save.isPending} disabled={what.length < 2 || !(n >= 1 && n <= 50)} className="sm:col-span-2">{tr('Add tools')}</Button></form></Modal>
}
const Condition = ({ value, set, label }: { value: string; set: (v: string) => void; label: string }) => <Field label={label}>{(a) => <Select {...a} value={value} onChange={(e) => set(e.target.value)}><option value="good">{tr('Good')}</option><option value="worn">{tr('Worn but works')}</option><option value="damaged">{tr('Damaged')}</option></Select>}</Field>

function GiveOut({ tool, d, onClose }: { tool?: Tool; d: Data; onClose: () => void }) {
  const [f, setF] = useState<FarmerRow>(), [days, setDays] = useState('2'), [condition, setCondition] = useState('good'), save = usePost(`/tools/${tool?.id}/out`, tr('{0} given out', tool?.code), onClose), n = Number(days)
  return <Modal open={!!tool} onClose={onClose} title={tr('Give out {0}', tool?.code)}>{!f ? <FarmerPicker onPick={setF} /> : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (n >= 1 && n <= 30) save.mutate({ farmer_id: f.id, days: n, condition }) }}><div className="flex items-center justify-between rounded-2xl bg-brand-soft px-4 py-3 font-semibold">{say(f.name)}, {say(f.village)}<Button look="plain" size="sm" onClick={() => setF(undefined)}>{tr('Change')}</Button></div><div className="grid grid-cols-2 gap-4"><Field label={tr('For how many days')} error={n >= 1 && n <= 30 ? undefined : tr('1 to 30')}>{(a) => <Input {...a} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />}</Field><Condition label={tr('Condition now')} value={condition} set={setCondition} /></div><p className="text-mute">{tr('Take {0} deposit. Rent will be {1}.', money(d.deposit), money(d.day_rate * (n || 0)))}</p><Button type="submit" busy={save.isPending}>{tr('Give out')}</Button></form>}</Modal>
}

function TakeBack({ loan, onClose }: { loan?: Loan; onClose: () => void }) {
  const [condition, setCondition] = useState('good'), [damage, setDamage] = useState(''), [note, setNote] = useState(''), cut = Number(damage) || 0
  const save = usePost(`/loans/${loan?.id}/back`, (r: any) => tr('Bill {0} for {1}. Give back {2} of the deposit.', r.number, money(r.rent), money(r.refund)), onClose)
  if (!loan) return null
  return <Modal open onClose={onClose} title={tr('Take back {0}', loan.code)} note={tr('From {0}, {1}', loan.farmer, loan.village)}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ condition, damage: cut, note: note || null }) }}><Condition label={tr('Condition now')} value={condition} set={setCondition} />{condition === 'damaged' && <><Field label={tr('Repair cost (₹)')} hint={tr('Comes out of the deposit first')}>{(a) => <Input {...a} inputMode="decimal" value={damage} onChange={(e) => setDamage(e.target.value.replace(/[^\d.]/g, ''))} />}</Field><Field label={tr('What is damaged?')}>{(a) => <Input {...a} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />}</Field></>}
    <dl className="num grid grid-cols-[1fr_auto] gap-y-1 rounded-2xl bg-sunk p-4"><dt className="text-mute">{tr('Rent{0}', loan.late_days > 0 && tr(', with {0} late', loan.late_days))}</dt><dd className="font-semibold">{money(loan.rent_so_far)}</dd><dt className="text-mute">{tr('Deposit to give back')}</dt><dd className="font-semibold">{money(Math.max(0, loan.deposit - cut))}</dd>{cut > loan.deposit && <><dt className="text-mute">{tr('Extra damage on the bill')}</dt><dd className="font-semibold">{money(cut - loan.deposit)}</dd></>}</dl><Button type="submit" busy={save.isPending}>{tr('Take back and make the bill')}</Button></form></Modal>
}
