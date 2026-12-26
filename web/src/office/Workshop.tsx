import { useQuery } from '@tanstack/react-query'
import { Check, PackagePlus, Plus, TriangleAlert, Wrench } from 'lucide-react'
import { useState } from 'react'
import { ago, api, day, money, num } from '@/lib/api'
import { usePost } from '@/lib/use'
import { Badge, Button, Card, cn, Empty, Field, Input, Load, Modal, PageHead, Select, Table, TextArea } from '@/ui/kit'
import { say, tr, trx } from '@/lib/tr'

type M = { id: number; name: string; status: string; meter: number; service: string; every_hours: number; last_on: string | null; hours_left: number; state: 'ok' | 'soon' | 'overdue' }
type Part = { id: number; name: string; fits: string; stock: number; min_stock: number; unit_cost: number }
type Broken = { id: number; machine: string; note: string; reported_at: string; fixed_at: string | null; cost: number }
type Data = { machines: M[]; all_machines: { id: number; name: string; status: string }[]; parts: Part[]; breakdowns: Broken[] }

export default function Workshop() {
  const q = useQuery({ queryKey: ['workshop'], queryFn: () => api<Data>('/workshop') }), [report, setReport] = useState(false), [fix, setFix] = useState<Broken>(), [service, setService] = useState<M>(), [part, setPart] = useState<Part>(), [fresh, setFresh] = useState(false)
  return (
    <>
      <PageHead title={tr('Workshop')} note={tr('Services are due by engine hours, because that is what wears a machine.')}><Button look="danger" icon={TriangleAlert} onClick={() => setReport(true)}>{tr('Report a breakdown')}</Button></PageHead>
      <Load q={q}>{(d) => { const open = d.breakdowns.filter((b) => !b.fixed_at); return <div className="grid gap-6">
        {open.length > 0 && <section className="grid gap-3">{open.map((b) => <Card key={b.id} className="flex flex-wrap items-center gap-4 border-brick/50 bg-brick-soft p-4"><TriangleAlert className="size-6 text-brick" /><div className="flex-1"><p className="font-semibold">{tr('{0} is broken down', b.machine)}</p><p>{say(b.note)}, {ago(b.reported_at)}</p></div><Button icon={Check} onClick={() => setFix(b)}>{tr('Mark as fixed')}</Button></Card>)}</section>}
        <section><h2 className="mb-2 text-lg">{tr('Service meter')}</h2><div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">{d.machines.map((m) => { const used = Math.min(1, Math.max(0, 1 - m.hours_left / m.every_hours)); return (
          <Card key={m.id} className={cn('flex flex-col px-4 py-3', m.state === 'overdue' && 'border-brick/50')}><div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{say(m.name)}</p><p className="num text-sm text-mute">{tr('Meter {0} h', num(m.meter, 1))}</p></div>{m.state === 'ok' ? <Badge tone="good">{tr('Fine')}</Badge> : <Badge tone={m.state === 'soon' ? 'warn' : 'bad'}>{m.state === 'soon' ? tr('Due soon') : tr('Overdue')}</Badge>}</div>
            <div className="mt-auto"><div className="mt-2.5 h-2 rounded-full bg-sunk"><div className={cn('h-full rounded-full', m.state === 'ok' ? 'bg-(--c1)' : m.state === 'soon' ? 'bg-(--c2)' : 'bg-(--c4)')} style={{ width: `${used * 100}%` }} /></div><div className="mt-2 flex items-center justify-between gap-2"><p className="text-sm text-mute">{tr('{0}, every {1}', m.hours_left > 0 ? tr('{0} hours left', num(m.hours_left, 0)) : tr('{0} hours past', num(-m.hours_left, 0)), num(m.every_hours, 0))}</p><Button look="soft" size="sm" onClick={() => setService(m)}>{tr('Serviced')}</Button></div></div></Card>) })}</div></section>
        <div className="grid gap-6 xl:grid-cols-2">
          <section><div className="mb-2 flex items-center justify-between"><h2 className="text-lg">{tr('Spare parts')}</h2><Button look="soft" size="sm" icon={Plus} onClick={() => setFresh(true)}>{tr('New part')}</Button></div><Table head={[tr('Part'), tr('In stock'), tr('Price'), '']}>{d.parts.map((p) => <tr key={p.id}><td className="font-medium">{say(p.name)}<p className="text-sm font-normal text-mute">{say(p.fits)}</p></td><td className="num"><strong>{p.stock}</strong> {p.stock < p.min_stock && <Badge tone="bad">{tr('Below {0}', p.min_stock)}</Badge>}</td><td className="num">{money(p.unit_cost)}</td><td className="text-right"><Button look="soft" size="sm" icon={PackagePlus} onClick={() => setPart(p)}>{tr('Add')}</Button></td></tr>)}</Table></section>
          <section><h2 className="mb-2 text-lg">{tr('Fixed before')}</h2><Table head={[tr('Machine'), tr('Problem'), tr('Fixed'), tr('Cost')]} empty={<Empty icon={Wrench} title={tr('No repairs yet')} />}>{d.breakdowns.filter((b) => b.fixed_at).map((b) => <tr key={b.id}><td className="font-medium">{say(b.machine)}</td><td>{say(b.note)}</td><td className="whitespace-nowrap">{day(b.fixed_at!)}</td><td className="num">{money(b.cost)}</td></tr>)}</Table></section>
        </div>
        <NewPart open={fresh} onClose={() => setFresh(false)} /><Report open={report} onClose={() => setReport(false)} d={d} /><Fix key={`f${fix?.id}`} b={fix} parts={d.parts} onClose={() => setFix(undefined)} />
        <Amount key={`s${service?.id}`} open={!!service} title={tr('{0} serviced', service?.name)} note={tr('{0}. The meter starts again from {1} hours.', service?.service, num(service?.meter ?? 0, 1))} label={tr('Cost (₹)')} path={`/machines/${service?.id}/serviced`} name="cost" done={tr('Service saved')} onClose={() => setService(undefined)} />
        <Amount key={`p${part?.id}`} open={!!part} title={tr('Add {0}', part?.name)} label={tr('How many came in?')} path={`/parts/${part?.id}/stock`} name="add" done={tr('Stock updated')} onClose={() => setPart(undefined)} />
      </div> }}</Load>
    </>
  )
}
function NewPart({ open, onClose }: { open: boolean; onClose: () => void }) {
  const none = { name: '', fits: '', stock: '0', min_stock: '1', unit_cost: '' }, [v, setV] = useState(none), save = usePost('/parts', tr('Part added'), () => { setV(none); onClose() })
  const text = (k: 'name' | 'fits', name: string, hint?: string) => <Field label={name} hint={hint}>{(a) => <Input {...a} required minLength={2} maxLength={60} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</Field>
  const count = (k: 'stock' | 'min_stock' | 'unit_cost', name: string) => <Field label={name}>{(a) => <Input {...a} required inputMode="numeric" maxLength={6} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '') })} />}</Field>
  return <Modal open={open} onClose={onClose} title={tr('New part')}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...v, stock: Number(v.stock), min_stock: Number(v.min_stock), unit_cost: Number(v.unit_cost) }) }}>{text('name', tr('Part'))}{text('fits', tr('Fits which machine?'))}{count('stock', tr('In stock now'))}{count('min_stock', tr('Warn me below'))}{count('unit_cost', tr('Price (₹)'))}<Button type="submit" busy={save.isPending} className="sm:col-span-2">{tr('Add part')}</Button></form></Modal>
}
function Amount({ open, onClose, title, note, label, path, name, done }: { open: boolean; onClose: () => void; title: string; note?: string; label: string; path: string; name: string; done: string }) {
  const [n, setN] = useState(''), save = usePost(path, done, onClose)
  return <Modal open={open} onClose={onClose} title={title} note={note}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ [name]: Number(n) }) }}><Field label={label}>{(a) => <Input {...a} required inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} />}</Field><Button type="submit" disabled={!n} busy={save.isPending}>{tr('Save')}</Button></form></Modal>
}
function Report({ open, onClose, d }: { open: boolean; onClose: () => void; d: Data }) {
  const [id, setId] = useState(''), [note, setNote] = useState(''), save = usePost('/breakdowns', (r: any) => r.jobs_moved ? tr('Reported. {0} jobs went back to the queue; plan again.', r.jobs_moved) : tr('Reported. No jobs were affected.'), () => { setId(''); setNote(''); onClose() })
  return <Modal open={open} onClose={onClose} title={tr('Report a breakdown')} note={tr('Its jobs go back to the queue with their tickets, and those farmers get a message.')}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ resource_id: Number(id), note }) }}><Field label={tr('Machine')}>{(a) => <Select {...a} required value={id} onChange={(e) => setId(e.target.value)}><option value="">{tr('Choose')}</option>{d.all_machines.filter((m) => m.status === 'active').map((m) => <option key={m.id} value={m.id}>{say(m.name)}</option>)}</Select>}</Field><Field label={tr('What happened?')} hint={tr('At least 5 letters')}>{(a) => <TextArea {...a} required minLength={5} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field><Button type="submit" look="danger" busy={save.isPending}>{tr('Stop this machine')}</Button></form></Modal>
}
function Fix({ b, parts, onClose }: { b?: Broken; parts: Part[]; onClose: () => void }) {
  const [cost, setCost] = useState('0'), [part, setPart] = useState(''), save = usePost(`/breakdowns/${b?.id}/fixed`, tr('{0} is working again', b?.machine), onClose), p = parts.find((x) => String(x.id) === part)
  return <Modal open={!!b} onClose={onClose} title={tr('{0} is fixed', b?.machine)}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ cost: Number(cost) || 0, part_id: part ? Number(part) : null }) }}><Field label={tr('Part used')} hint={tr('Taken out of the stock')}>{(a) => <Select {...a} value={part} onChange={(e) => setPart(e.target.value)}><option value="">{tr('No part')}</option>{parts.map((x) => <option key={x.id} value={x.id} disabled={!x.stock}>{tr('{0}, {1} left', x.name, x.stock)}</option>)}</Select>}</Field><Field label={tr('Labour and other cost (₹)')}>{(a) => <Input {...a} inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/\D/g, ''))} />}</Field><p className="text-mute">{trx('Total repair cost: {0}', <strong className="num text-ink">{money((Number(cost) || 0) + (p?.unit_cost ?? 0))}</strong>)}</p><Button type="submit" busy={save.isPending}>{tr('Back to work')}</Button></form></Modal>
}
