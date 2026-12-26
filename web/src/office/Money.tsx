import { useQuery } from '@tanstack/react-query'
import { Check, HandCoins, Landmark, Plus } from 'lucide-react'
import { useState } from 'react'
import { api, day, isoDay, money, num } from '@/lib/api'
import { usePost, useSave } from '@/lib/use'
import { Badge, Button, Card, cn, Confirm, Empty, Field, Input, Load, Modal, PageHead, Select, Table } from '@/ui/kit'
import { say, tr } from '@/lib/tr'

type Op = { id: number; name: string; hours: number; amount: number; jobs: number }
type Data = { operators: Op[]; emis: { id: number; machine: string; due_on: string; amount: number; paid_on: string | null }[]; subsidies: { id: number; machine: string; scheme: string; machine_cost: number; pct: number; amount: number; status: string; steps: string[]; history: { status: string; on: string }[] }[] }
const STEP: Record<string, string> = { documents: 'Papers ready', submitted: 'Submitted', inspected: 'Inspected', approved: 'Approved', received: 'Money received' }

export default function Money() {
  const q = useQuery({ queryKey: ['finance'], queryFn: () => api<Data>('/finance') }), [who, setWho] = useState<Op>(), [add, setAdd] = useState<'loan' | 'claim'>()
  const pay = useSave((id: number) => api('/finance/operators/pay', { operator_id: id, up_to: isoDay() }), tr('Marked as paid'), () => setWho(undefined)), emi = useSave((id: number) => api(`/finance/emis/${id}/paid`, {}), tr('EMI marked as paid')), next = useSave((id: number) => api(`/finance/subsidies/${id}/next`, {}), tr('Claim moved to the next step'))
  return (
    <>
      <PageHead title={tr('Pay and loans')} note={tr('Dharti keeps the record. The money itself moves through your bank or by hand.')}><Button look="soft" icon={Plus} onClick={() => setAdd('claim')}>{tr('Add a subsidy claim')}</Button><Button look="soft" icon={Plus} onClick={() => setAdd('loan')}>{tr('Add a loan')}</Button></PageHead>
      <Load q={q}>{(d) => <div className="grid gap-6">
        <section><h2 className="mb-2 text-lg">{tr('Operator pay waiting')}</h2><Table head={[tr('Operator'), tr('Jobs'), tr('Engine hours'), tr('To pay'), '']} empty={<Empty icon={HandCoins} title={tr('Everyone is paid')}>{tr('New pay adds up as jobs are confirmed.')}</Empty>}>{d.operators.map((o) => <tr key={o.id} className="num"><td className="font-semibold">{say(o.name)}</td><td>{o.jobs}</td><td>{num(o.hours, 1)}</td><td className="font-semibold">{money(o.amount)}</td><td className="text-right"><Button look="soft" size="sm" icon={Check} onClick={() => setWho(o)}>{tr('Mark as paid')}</Button></td></tr>)}</Table></section>
        <section><h2 className="mb-2 text-lg">{tr('Subsidy claim')}</h2>{!d.subsidies.length && <Card><Empty icon={Landmark} title={tr('No claims yet')}>{tr('Add one when you apply for a government subsidy.')}</Empty></Card>}<div className="grid gap-3">{d.subsidies.map((s) => { const at = s.steps.indexOf(s.status); return <Card key={s.id} className="p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{say(s.machine)}</p><p className="text-mute">{tr('{0} on {1}', s.scheme, money(s.machine_cost))}</p></div><p className="font-head text-2xl font-bold">{money(s.amount)}</p></div>
          <ol className="mt-5 grid gap-3 sm:grid-cols-5 sm:gap-0">{s.steps.map((x, i) => <li key={x} className="relative flex items-center gap-3 sm:block"><span className={cn('hidden h-1 sm:absolute sm:left-0 sm:right-0 sm:top-3 sm:block', i <= at ? 'bg-(--c1)' : 'bg-line')} /><span className={cn('relative grid size-7 place-items-center rounded-full', i <= at ? 'bg-brand text-brand-ink' : 'border-2 bg-card text-mute')}>{i <= at ? <Check className="size-4" /> : <span className="size-1.5 rounded-full bg-current" />}</span><div className="sm:mt-2"><p className={cn('font-medium', i > at && 'text-mute')}>{say(STEP[x])}</p><p className="text-sm text-mute">{s.history.find((h) => h.status === x) && day(s.history.find((h) => h.status === x)!.on)}</p></div></li>)}</ol>
          {at < s.steps.length - 1 && <Button look="soft" className="mt-4" busy={next.isPending} onClick={() => next.mutate(s.id)}>{tr('Mark “{0}”', STEP[s.steps[at + 1]])}</Button>}</Card> })}</div></section>
        <section><h2 className="mb-2 text-lg">{tr('Loan EMIs')}</h2><Table head={[tr('Machine'), tr('Due'), tr('Amount'), '']} empty={<Empty icon={HandCoins} title={tr('No loan payments left')} />}>{d.emis.filter((e) => !e.paid_on).map((e) => <tr key={e.id} className="num"><td className="font-semibold">{say(e.machine)}</td><td>{day(e.due_on, true)} {e.due_on < isoDay() && <Badge tone="bad">{tr('Late')}</Badge>}</td><td>{money(e.amount)}</td><td className="text-right"><Button look="soft" size="sm" icon={Check} busy={emi.isPending && emi.variables === e.id} onClick={() => emi.mutate(e.id)}>{tr('Mark as paid')}</Button></td></tr>)}</Table></section>
        <Add key={add} what={add} onClose={() => setAdd(undefined)} />
        <Confirm open={!!who} onClose={() => setWho(undefined)} title={tr('Mark {0}\'s pay as given?', who?.name)} yes={tr('Mark as paid')} busy={pay.isPending} onYes={() => pay.mutate(who!.id)}>{tr('{0} for {1} jobs. Do this after you hand over the money.', money(who?.amount ?? 0), who?.jobs)}</Confirm>
      </div>}</Load>
    </>
  )
}

function Add({ what, onClose }: { what?: 'loan' | 'claim'; onClose: () => void }) {
  const list = useQuery({ queryKey: ['machines'], queryFn: () => api<{ machines: { id: number; name: string; kind: string; status: string }[] }>('/machines'), enabled: !!what }).data?.machines.filter((m) => m.kind !== 'operator' && m.status !== 'retired') ?? []
  const [v, setV] = useState({ resource_id: '', amount: '', first_due: '', months: '12', scheme: '', machine_cost: '', pct: '40' }), set = (k: keyof typeof v, digits = false) => (e: { target: { value: string } }) => setV({ ...v, [k]: digits ? e.target.value.replace(/[^\d.]/g, '') : e.target.value })
  const loan = usePost('/finance/loans', tr('Loan saved'), onClose), claim = usePost('/finance/subsidies', tr('Claim saved'), onClose), id = Number(v.resource_id)
  const box = (k: keyof typeof v, name: string, hint?: string) => <Field label={name} hint={hint}>{(a) => <Input {...a} required inputMode="decimal" value={v[k]} onChange={set(k, true)} />}</Field>
  return (
    <Modal open={!!what} onClose={onClose} title={what === 'loan' ? tr('Add a loan') : tr('Add a subsidy claim')}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); what === 'loan' ? loan.mutate({ resource_id: id, amount: Number(v.amount), first_due: v.first_due, months: Number(v.months) }) : claim.mutate({ resource_id: id, scheme: v.scheme, machine_cost: Number(v.machine_cost), pct: Number(v.pct) }) }}>
        <Field label={tr('Machine')} className="sm:col-span-2">{(a) => <Select {...a} required value={v.resource_id} onChange={set('resource_id')}><option value="">{tr('Choose')}</option>{list.map((m) => <option key={m.id} value={m.id}>{say(m.name)}</option>)}</Select>}</Field>
        {what === 'loan' ? <>{box('amount', tr('Each month (₹)'))}{box('months', tr('How many months left?'))}<Field label={tr('Next payment on')} hint={tr('A day from 1 to 28')} className="sm:col-span-2">{(a) => <Input {...a} type="date" required value={v.first_due} onChange={set('first_due')} />}</Field></>
          : <><Field label={tr('Scheme')} className="sm:col-span-2">{(a) => <Input {...a} required minLength={2} maxLength={60} value={v.scheme} onChange={set('scheme')} placeholder={tr('Name of the government scheme')} />}</Field>{box('machine_cost', tr('Price of the machine (₹)'))}{box('pct', tr('Subsidy %'))}</>}
        <Button type="submit" busy={loan.isPending || claim.isPending} className="sm:col-span-2">{tr('Save')}</Button>
      </form>
    </Modal>
  )
}
