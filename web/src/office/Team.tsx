import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plus } from 'lucide-react'
import { useState } from 'react'
import { ago, api, num } from '@/lib/api'
import { useMe } from '@/lib/session'
import { usePost, useSave } from '@/lib/use'
import { Badge, Button, Card, Field, Input, Load, Modal, PageHead, Pills, Select, Table } from '@/ui/kit'
import { useLookups } from './BookingForm'
import { isHindi, say, tr } from '@/lib/tr'

type U = { id: number; login_id: string; name: string; phone: string; role: string; active: boolean }
type Data = { users: U[]; farmer_logins: number; free_operators: { id: number; name: string }[]; connections: Record<keyof typeof LINKS, boolean>; settings: { key: string; value: number; label: string; unit: string }[]; audit: { id: number; who: string; action: string; entity: string; detail: Record<string, unknown>; at: string }[] }
// What each connection does, and what happens while it is off
const LINKS = {
  speech: ['Voice notes to words', 'Hindi voice notes are written out on this computer.', 'Voice notes still arrive and can be played. Run setup.ps1 to get the words too.'],
  whatsapp: ['WhatsApp', 'Messages go out and come in on your business number.', 'Messages are saved here but not sent. Needs a Meta business account.'],
  payment: ['Online payment', 'Farmers pay a bill with UPI or a card.', 'The office takes cash or UPI and writes it in the khata. Needs a Razorpay account.'],
  upi: ['UPI QR on bills', 'Every bill shows a QR for any UPI app.', 'Add your own UPI ID to show a QR on every bill.'],
  calls: ['Call service', 'Missed calls on your business number become requests.', 'The Android app on the office phone sends missed calls already. A call service such as Exotel is only for a big office.'],
} as const
function Connections({ on }: { on: Data['connections'] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2">{(Object.keys(LINKS) as (keyof typeof LINKS)[]).map((k) => <li key={k}><Card className="flex h-full items-start justify-between gap-4 p-4"><div><p className="font-semibold">{say(LINKS[k][0])}</p><p className="text-sm text-mute">{say(LINKS[k][on[k] ? 1 : 2])}</p></div>{on[k] ? <Badge tone="good">{tr('On')}</Badge> : <Badge>{tr('Off')}</Badge>}</Card></li>)}</ul>
  )
}
const ROLE: Record<string, string> = { owner: 'Owner', staff: 'Office', operator: 'Operator', mechanic: 'Mechanic' }

export default function Team() {
  const q = useQuery({ queryKey: ['team'], queryFn: () => api<Data>('/team') }), [tab, setTab] = useState<'people' | 'rules' | 'links' | 'history'>('people'), [add, setAdd] = useState(false), [reset, setReset] = useState<U>(), me = useMe()
  const edit = useSave(({ id, ...b }: { id: number; active: boolean }) => api(`/team/${id}`, b, 'PATCH'), tr('Account updated'))
  return (
    <>
      <PageHead title={tr('Team and settings')}><Button icon={Plus} onClick={() => setAdd(true)}>{tr('Add a person')}</Button></PageHead>
      <div className="mb-4"><Pills label={tr('Show')} value={tab} onChange={setTab} options={[['people', tr('People')], ['rules', tr('Business rules')], ['links', tr('Connections')], ['history', tr('Who did what')]]} /></div>
      <Load q={q}>{(d) => <>
        {tab === 'people' && <><Table head={[tr('Login ID'), tr('Name'), tr('Mobile'), tr('Work'), tr('Account'), '']}>{d.users.map((u) => <tr key={u.id}><td className="num font-semibold">{u.login_id}</td><td className="font-semibold">{u.name}</td><td className="num">{u.phone}</td><td>{say(ROLE[u.role])}</td><td>{u.active ? <Badge tone="good">{tr('On')}</Badge> : <Badge tone="bad">{tr('Off')}</Badge>}</td><td><div className="flex justify-end gap-2"><Button look="soft" size="sm" icon={KeyRound} onClick={() => setReset(u)}>{tr('New password')}</Button>{u.id !== me?.id && <Button look="plain" size="sm" onClick={() => edit.mutate({ id: u.id, active: !u.active })}>{u.active ? tr('Switch off') : tr('Switch on')}</Button>}</div></td></tr>)}</Table><p className="mt-3 text-mute">{tr('People sign in with the login ID or the mobile number, and their password.')} {tr('{0} farmers have their own login. They sign up themselves.', d.farmer_logins)}</p></>}
        {tab === 'rules' && <div className="grid gap-3 md:grid-cols-2">{d.settings.map((s) => <Rule key={`${s.key}${s.value}`} s={s} />)}<Bigha /></div>}
        {tab === 'links' && <Connections on={d.connections} />}
        {tab === 'history' && <Table head={[tr('When'), tr('Who'), tr('Did what'), tr('Details')]}>{d.audit.map((a) => <tr key={a.id}><td className="whitespace-nowrap text-mute">{ago(a.at)}</td><td className="font-medium">{say(a.who)}</td><td>{isHindi() ? say(a.action) : a.action[0].toUpperCase() + a.action.slice(1)}</td><td className="text-sm text-mute">{Object.entries(a.detail ?? {}).filter(([, v]) => v != null).map(([k, v]) => `${say(k.replaceAll('_', ' '))}: ${say(String(v))}`).join(', ')}</td></tr>)}</Table>}
        <AddPerson open={add} onClose={() => setAdd(false)} free={d.free_operators} />{reset && <Reset u={reset} onClose={() => setReset(undefined)} />}
      </>}</Load>
    </>
  )
}
/** One bigha is not the same size everywhere, so each village has its own. */
function Bigha() {
  const look = useLookups(), [id, setId] = useState(''), [n, setN] = useState(''), v = look.data?.villages.find((x) => String(x.id) === id)
  const save = useSave(() => api(`/villages/${id}`, { acres_per_bigha: Number(n) }, 'PATCH'), tr('Bigha size saved for {0}', v?.name))
  return <Card className="p-4"><form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}><Field label={tr('Size of a bigha')} hint={tr('Fields saved before keep their size')} className="min-w-40 flex-1">{(a) => <Select {...a} value={id} onChange={(e) => { setId(e.target.value); setN(String(look.data?.villages.find((x) => String(x.id) === e.target.value)?.acres_per_bigha ?? '')) }}><option value="">{tr('Choose the village')}</option>{look.data?.villages.map((x) => <option key={x.id} value={x.id}>{say(x.name)}</option>)}</Select>}</Field><Field label={tr('Acres')} hint=" " className="w-24">{(a) => <Input {...a} inputMode="decimal" disabled={!v} value={n} onChange={(e) => setN(e.target.value.replace(/[^\d.]/g, ''))} />}</Field><Button type="submit" look="soft" className="mb-6" disabled={!v || !(Number(n) > 0) || Number(n) === v.acres_per_bigha} busy={save.isPending}>{tr('Save')}</Button></form></Card>
}
function Rule({ s }: { s: Data['settings'][number] }) {
  const [v, setV] = useState(num(s.value).replaceAll(',', '')), save = useSave((value: number) => api(`/settings/${s.key}`, { value }, 'PUT'), tr('Rule saved'))
  return <Card className="p-4"><form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(Number(v)) }}><Field label={say(s.label)} hint={say(s.unit)} className="flex-1">{(a) => <Input {...a} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} />}</Field><Button type="submit" look="soft" className="mb-6" disabled={v === '' || Number(v) === s.value} busy={save.isPending}>{tr('Save')}</Button></form></Card>
}
function Reset({ u, onClose }: { u: U; onClose: () => void }) {
  const [p, setP] = useState(''), save = useSave(() => api(`/team/${u.id}`, { password: p }, 'PATCH'), tr('New password set for {0}', u.name), onClose)
  return <Modal open onClose={onClose} title={tr('New password for {0}', u.name)} note={tr('They are signed out everywhere and use this next time.')}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}><Field label={tr('New password')} hint={tr('At least 8 characters')}>{(a) => <Input {...a} type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={p} onChange={(e) => setP(e.target.value)} />}</Field><Button type="submit" busy={save.isPending} disabled={p.length < 8}>{tr('Set password')}</Button></form></Modal>
}
function AddPerson({ open, onClose, free }: { open: boolean; onClose: () => void; free: Data['free_operators'] }) {
  const none = { name: '', phone: '', password: '', role: 'staff', resource_id: '' }, [v, setV] = useState(none), save = usePost('/team', (r: any) => tr('Account made. The login ID is {0}.', r.login_id), () => { setV(none); onClose() }), set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return <Modal open={open} onClose={onClose} title={tr('Add a person')}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...v, resource_id: v.role === 'operator' && v.resource_id ? Number(v.resource_id) : null }) }}><Field label={tr('Full name')}>{(a) => <Input {...a} required minLength={2} value={v.name} onChange={set('name')} />}</Field><Field label={tr('Mobile number')}>{(a) => <Input {...a} required pattern="[6-9][0-9]{9}" title={tr('10-digit mobile number')} inputMode="numeric" maxLength={10} value={v.phone} onChange={set('phone')} />}</Field><Field label={tr('Work')}>{(a) => <Select {...a} value={v.role} onChange={set('role')}><option value="staff">{tr('Office')}</option><option value="operator">{tr('Operator')}</option><option value="mechanic">{tr('Mechanic')}</option></Select>}</Field>{v.role === 'operator' && <Field label={tr('Which operator?')} hint={tr('A new operator also joins the schedule')}>{(a) => <Select {...a} value={v.resource_id} onChange={set('resource_id')}><option value="">{tr('Someone new')}</option>{free.map((o) => <option key={o.id} value={o.id}>{say(o.name)}</option>)}</Select>}</Field>}<Field label={tr('First password')} hint={tr('At least 8 characters')}>{(a) => <Input {...a} type="password" autoComplete="new-password" required minLength={8} value={v.password} onChange={set('password')} />}</Field><Button type="submit" busy={save.isPending} className="sm:col-span-2">{tr('Make account')}</Button></form></Modal>
}
