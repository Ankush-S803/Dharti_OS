import { useQuery } from '@tanstack/react-query'
import { Cog, Pencil, Plus, Shapes, Tractor, UserRound } from 'lucide-react'
import { useState } from 'react'
import { api, money, num } from '@/lib/api'
import { useMe } from '@/lib/session'
import { usePost, useSave, type MachineType } from '@/lib/use'
import { Badge, Button, Card, cn, Field, Input, Load, Modal, PageHead, Pills, Select, Table } from '@/ui/kit'
import { learn, say, tr } from '@/lib/tr'

type Machine = { id: number; kind: string; name: string; status: string; meter: number; litres_per_hour: number | null; jobs_ahead: number }
type Work = { code: string; name: string; name_hi: string; unit: 'hour' | 'acre'; rate: number; needs: string[]; acres_per_hour: number; active: boolean }
type Data = { types: MachineType[]; machines: Machine[]; services: Work[] }
const digits = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')

/** Everything the business can rent out. Add a machine here and the planner, the workshop and the booking forms use it at once. */
export default function Machines() {
  const q = useQuery({ queryKey: ['machines'], queryFn: async () => { const d = await api<Data>('/machines'); learn(d.types); learn(d.services); return d } }), owner = useMe()?.role === 'owner'
  const [tab, setTab] = useState<'machines' | 'work'>('machines'), [add, setAdd] = useState<string>(), [edit, setEdit] = useState<Machine>(), [type, setType] = useState(false), [work, setWork] = useState(false), [price, setPrice] = useState<Work>()
  return (
    <>
      <PageHead title={tr('Machines')} note={tr('Add a tractor, a drill or a new kind of machine. It can be booked and planned at once.')}>{owner && <Button look="soft" icon={Shapes} onClick={() => setType(true)}>{tr('New type of machine')}</Button>}<Button icon={Plus} onClick={() => setAdd('tractor')}>{tr('Add a machine')}</Button></PageHead>
      <div className="mb-4 [&>div]:w-fit"><Pills label={tr('Show')} value={tab} onChange={setTab} options={[['machines', tr('Machines and operators')], ['work', tr('Work and rates')]]} /></div>
      <Load q={q}>{(d) => { const name = new Map([...d.types.map((t): [string, string] => [t.code, t.name]), ['operator', 'Operator']]); return <>
        {tab === 'machines' && <div className="gap-4 md:columns-2 xl:columns-3">{[...d.types.toSorted((a, b) => Number(b.code === 'tractor') - Number(a.code === 'tractor') || Number(b.engine) - Number(a.engine)), { code: 'operator', name: 'Operator', engine: false }].map((t) => {
          const list = d.machines.filter((m) => m.kind === t.code), Icon = t.code === 'operator' ? UserRound : t.engine ? Tractor : Cog
          return (
            <Card key={t.code} className="mb-4 break-inside-avoid overflow-hidden">
              <div className="flex items-center gap-2.5 border-b bg-sunk/60 px-4 py-2"><Icon className="size-5 text-brand" aria-hidden="true" /><h2 className="flex-1 text-lg">{say(t.name)}</h2><span className="num font-semibold text-mute">{list.filter((m) => m.status !== 'retired').length}</span><Button look="soft" size="sm" icon={Plus} aria-label={tr('Add: {0}', t.name)} onClick={() => setAdd(t.code)}>{tr('Add')}</Button></div>
              {list.length ? <ul className="divide-y">{list.map((m) => <li key={m.id} className={cn('flex items-center gap-2 px-4 py-1.5', m.status === 'retired' && 'opacity-70')}><div className="min-w-0 flex-1"><p className="truncate font-medium">{say(m.name)}</p><p className="num text-sm text-mute">{[t.engine && tr('Meter {0} h', num(m.meter, 1)), m.jobs_ahead > 0 && (m.jobs_ahead === 1 ? tr('1 job planned') : tr('{0} jobs planned', m.jobs_ahead))].filter(Boolean).join(', ') || tr('No jobs planned')}</p></div>
                {m.status === 'down' ? <Badge tone="bad">{tr('Under repair')}</Badge> : m.status === 'retired' && <Badge>{tr('Not in use')}</Badge>}<button aria-label={tr('Change {0}', m.name)} onClick={() => setEdit(m)} className="grid size-8 place-items-center rounded-lg text-mute hover:bg-sunk hover:text-ink"><Pencil className="size-4" /></button></li>)}</ul> : <p className="px-4 py-3 text-mute">{tr('None yet. Farmers can book this work once you add one.')}</p>}
            </Card>
          ) })}</div>}
        {tab === 'work' && <><Table head={[tr('Work'), tr('Needs'), tr('Rate'), tr('Speed'), tr('Can be booked'), '']}>{d.services.map((s) => <tr key={s.code} className={cn(!s.active && 'text-mute')}><td className="font-semibold">{say(s.name)}</td><td>{s.needs.map((n) => say(name.get(n) ?? n)).join(' + ')}</td><td className="num whitespace-nowrap font-semibold">{money(s.rate)} / {say(s.unit)}</td><td className="num whitespace-nowrap">{tr('{0} acres an hour', num(s.acres_per_hour))}</td><td>{s.active ? <Badge tone="good">{tr('Yes')}</Badge> : <Badge>{tr('No')}</Badge>}</td><td className="text-right">{owner && <Button look="soft" size="sm" icon={Pencil} onClick={() => setPrice(s)}>{tr('Change')}</Button>}</td></tr>)}</Table>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-mute">{owner ? tr('A new rate counts for bills made from now on. Old bills do not change.') : tr('Only the owner can change rates.')}</p>{owner && <Button look="soft" icon={Plus} onClick={() => setWork(true)}>{tr('New work for a machine')}</Button>}</div></>}
        <AddMachine key={add} kind={add} types={d.types} onClose={() => setAdd(undefined)} />
        {edit && <EditMachine m={edit} onClose={() => setEdit(undefined)} />}{price && <EditWork s={price} onClose={() => setPrice(undefined)} />}
        <NewWork key={`t${type}`} open={type} fresh types={d.types} onClose={() => setType(false)} /><NewWork key={`w${work}`} open={work} types={d.types} onClose={() => setWork(false)} />
      </> }}</Load>
    </>
  )
}

function AddMachine({ kind, types, onClose }: { kind?: string; types: MachineType[]; onClose: () => void }) {
  const [v, setV] = useState({ kind: kind ?? 'tractor', name: '', meter: '', litres: '' }), engine = types.find((t) => t.code === v.kind)?.engine, person = v.kind === 'operator'
  const save = usePost<{ name: string }>('/machines', (r) => tr('{0} added. The planner can use it now.', r.name), onClose)
  return (
    <Modal open={!!kind} onClose={onClose} title={person ? tr('Add an operator') : tr('Add a machine')}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ kind: v.kind, name: v.name, meter: Number(v.meter) || 0, litres_per_hour: Number(v.litres) || null }) }}>
        <Field label={tr('Type')}>{(a) => <Select {...a} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{types.map((t) => <option key={t.code} value={t.code}>{say(t.name)}</option>)}<option value="operator">{tr('Operator')}</option></Select>}</Field>
        <Field label={tr('Name')} hint={person ? tr('For a phone login, add them in Team and settings.') : tr('For example Tractor T9 Swaraj')}>{(a) => <Input {...a} required minLength={2} maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
        {engine && <><Field label={tr('Engine meter now (hours)')} hint={tr('Service dates count from here')}>{(a) => <Input {...a} inputMode="decimal" placeholder="0" value={v.meter} onChange={(e) => setV({ ...v, meter: digits(e.target.value) })} />}</Field><Field label={tr('Usual diesel (litres an hour)')} hint={tr('Used to spot diesel that goes missing')}>{(a) => <Input {...a} inputMode="decimal" value={v.litres} onChange={(e) => setV({ ...v, litres: digits(e.target.value) })} />}</Field></>}
        <Button type="submit" busy={save.isPending} disabled={v.name.trim().length < 2} className="sm:col-span-2">{tr('Add')}</Button>
      </form>
    </Modal>
  )
}

function EditMachine({ m, onClose }: { m: Machine; onClose: () => void }) {
  const [name, setName] = useState(m.name), save = useSave((b: object) => api(`/machines/${m.id}`, b, 'PATCH'), tr('Saved'), onClose), gone = m.status === 'retired'
  return (
    <Modal open onClose={onClose} title={say(m.name)}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ name }) }}><Field label={tr('Name')}>{(a) => <Input {...a} required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Button type="submit" busy={save.isPending} disabled={name.trim() === m.name || name.trim().length < 2}>{tr('Save name')}</Button></form>
      <div className="mt-5 flex items-center justify-between gap-4 border-t pt-4"><p className="text-mute">{gone ? tr('It is not in use, so the planner leaves it out.') : tr('Sold or not used any more? Old jobs and bills stay complete.')}</p><Button look={gone ? 'soft' : 'danger'} busy={save.isPending} onClick={() => save.mutate({ in_use: gone })}>{gone ? tr('Use it again') : tr('Take out of use')}</Button></div>
    </Modal>
  )
}

function EditWork({ s, onClose }: { s: Work; onClose: () => void }) {
  const [v, setV] = useState({ rate: String(s.rate), speed: String(s.acres_per_hour) }), save = useSave((b: object) => api(`/services/${s.code}`, b, 'PATCH'), tr('Saved'), onClose)
  return (
    <Modal open onClose={onClose} title={say(s.name)} note={tr('A new rate counts for bills made from now on. Old bills do not change.')}>
      <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ rate: Number(v.rate), acres_per_hour: Number(v.speed) }) }}>
        <Field label={s.unit === 'acre' ? tr('Rate for an acre (₹)') : tr('Rate for an hour (₹)')}>{(a) => <Input {...a} required inputMode="decimal" value={v.rate} onChange={(e) => setV({ ...v, rate: digits(e.target.value) })} />}</Field><Field label={tr('Acres in an hour')}>{(a) => <Input {...a} required inputMode="decimal" value={v.speed} onChange={(e) => setV({ ...v, speed: digits(e.target.value) })} />}</Field>
        <Button type="submit" busy={save.isPending} disabled={!(Number(v.rate) > 0) || !(Number(v.speed) > 0)} className="col-span-2">{tr('Save')}</Button>
      </form>
      <div className="mt-5 flex items-center justify-between gap-4 border-t pt-4"><p className="text-mute">{s.active ? tr('Farmers and the office can book this work.') : tr('Nobody can book this work now.')}</p><Button look="soft" busy={save.isPending} onClick={() => save.mutate({ active: !s.active })}>{s.active ? tr('Stop bookings') : tr('Allow bookings')}</Button></div>
    </Modal>
  )
}

/** A new type of machine with its price, or one more kind of work for a machine we have. */
function NewWork({ open, fresh, types, onClose }: { open: boolean; fresh?: boolean; types: MachineType[]; onClose: () => void }) {
  const [v, setV] = useState({ name: '', name_hi: '', engine: 'yes', machine: 'tractor', unit: 'acre', rate: '', speed: '1', every: '250' }), set = (k: keyof typeof v, n = false) => (e: { target: { value: string } }) => setV({ ...v, [k]: n ? digits(e.target.value) : e.target.value })
  const same = { name: v.name, name_hi: v.name_hi, unit: v.unit, rate: Number(v.rate), acres_per_hour: Number(v.speed) }, self = v.engine === 'yes'
  const save = usePost(fresh ? '/machine-types' : '/services', fresh ? tr('Saved. Now add the machine itself.') : tr('Saved. It can be booked now.'), onClose)
  return (
    <Modal open={open} onClose={onClose} title={fresh ? tr('New type of machine') : tr('New work for a machine')} note={fresh ? tr('For example a sugarcane harvester or a potato planter.') : tr('For example tractor with trolley.')}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(fresh ? { ...same, engine: self, service_every: self ? Number(v.every) || null : null } : { ...same, machine: v.machine }) }}>
        <Field label={tr('Name in English')}>{(a) => <Input {...a} required minLength={2} maxLength={60} value={v.name} onChange={set('name')} />}</Field><Field label={tr('Name in Hindi')} hint={tr('Farmers see this one')}>{(a) => <Input {...a} lang="hi" required minLength={2} maxLength={60} value={v.name_hi} onChange={set('name_hi')} />}</Field>
        {fresh ? <Field label={tr('Does it have its own engine?')} className="sm:col-span-2">{(a) => <Select {...a} value={v.engine} onChange={set('engine')}><option value="yes">{tr('Yes, it drives itself')}</option><option value="no">{tr('No, a tractor pulls it')}</option></Select>}</Field>
          : <Field label={tr('Machine')} className="sm:col-span-2">{(a) => <Select {...a} value={v.machine} onChange={set('machine')}>{types.map((t) => <option key={t.code} value={t.code}>{say(t.name)}</option>)}</Select>}</Field>}
        <Field label={tr('Billed by')}>{(a) => <Select {...a} value={v.unit} onChange={set('unit')}><option value="acre">{tr('Acre')}</option><option value="hour">{tr('Engine hour')}</option></Select>}</Field><Field label={v.unit === 'acre' ? tr('Rate for an acre (₹)') : tr('Rate for an hour (₹)')}>{(a) => <Input {...a} required inputMode="decimal" value={v.rate} onChange={set('rate', true)} />}</Field>
        <Field label={tr('Acres in an hour')} hint={tr('The planner uses this for the length of a job')}>{(a) => <Input {...a} required inputMode="decimal" value={v.speed} onChange={set('speed', true)} />}</Field>{fresh && self && <Field label={tr('Service every (hours)')}>{(a) => <Input {...a} required inputMode="numeric" value={v.every} onChange={set('every', true)} />}</Field>}
        <Button type="submit" busy={save.isPending} disabled={!(Number(v.rate) > 0) || !(Number(v.speed) > 0)} className="sm:col-span-2">{tr('Save')}</Button>
      </form>
    </Modal>
  )
}
