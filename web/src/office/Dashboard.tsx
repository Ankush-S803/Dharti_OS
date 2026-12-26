import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, CalendarRange, ChevronRight, Download, Fuel, Inbox, PackageOpen, SprayCan, Ticket, Tractor, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, day, money, num, shortMoney } from '@/lib/api'
import { native } from '@/lib/native'
import { useMe } from '@/lib/session'
import { axis, Key, Tip } from '@/ui/charts'
import { Badge, Button, Card, cn, Empty, Load, Pills, Stat, Stats } from '@/ui/kit'
import { Mascot } from '@/ui/Mascot'
import type { Todo } from './Shell'
import { say, tr } from '@/lib/tr'

type Machine = { id: number; name: string; kind: string; status: string; income: number; diesel: number; operator_pay: number; repairs: number; emi: number; jobs: number; cost: number; profit: number; busy_pct: number }
type Data = {
  label: string; from: string; to: string; income: number; cost: number; profit: number; tool_income: number; collected: number; dues: number; overdue: { bills: number; amount: number }; machines: Machine[]
  months: { label: string; billed: number; collected: number }[]; villages: { id: number; name: string; dues: number; farmers: number }[]; todo: Todo; acres: number
  diesel_flags: { ticket_no: number; machine: string; operator: string; day: string; litres_per_hour: number; usual: number }[]
}
type Period = 'today' | 'week' | 'season'

const whole = (n: number) => money(Math.round(n))

export default function Dashboard() {
  const [period, setPeriod] = useState<Period>('season'), me = useMe()
  const q = useQuery({ queryKey: ['dashboard', period], queryFn: () => api<Data>(`/dashboard?period=${period}`), placeholderData: (old) => old })
  const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }))
  const hello = hour < 12 ? tr('Good morning') : hour < 17 ? tr('Good afternoon') : tr('Good evening')
  return (
    <Load q={q} rows={4}>{(d) => (
      <div className="grid gap-4">
        <section className="field-night flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl px-5 py-3">
          <Mascot size={64} className="hidden sm:block" />
          <div className="min-w-0 flex-1 basis-80"><h1 className="text-2xl">{hello}, {me?.name.split(' ')[0]}</h1>
            <p className="opacity-90">{tr('{0} {1} on the board today, {2} waiting for a time, and {3} still to collect.', d.todo.jobs_today, d.todo.jobs_today === 1 ? 'job' : 'jobs', d.todo.waiting, whole(d.dues))}</p></div>
          <div className="flex flex-wrap gap-2.5"><Link to="/app/schedule"><Button look="white" icon={CalendarRange}>{tr('Open the schedule')}</Button></Link><Link to="/app/bookings"><Button look="glass" icon={Ticket}>{tr('Plan waiting bookings')}</Button></Link></div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3"><Pills label={tr('Period')} value={period} onChange={setPeriod} options={[['today', tr('Today')], ['week', tr('Last 7 days')], ['season', tr('This season')]]} /><p className="text-mute">{tr('{0}, {1} acres done', d.from === d.to ? day(d.from, true) : tr('{0} to {1}', day(d.from), day(d.to, true)), num(d.acres, 0))}</p></div>
        <Stats className="grid-cols-2 xl:grid-cols-4">
          <Stat label={tr('Billed')} value={d.income} show={whole} note={tr('{0} received', whole(d.collected))} />
          <Stat label={tr('Running cost')} value={d.cost} show={whole} note={tr('Diesel, operators and repairs')} />
          <Stat label={tr('Left after costs')} value={d.profit} show={whole} note={tr('Before loan EMIs')} />
          <Stat label={tr('Overdue')} value={d.overdue.amount} show={whole} bad={d.overdue.bills > 0} note={<Link to="/app/bills" search={{ show: 'overdue' } as never} className="underline">{tr('{0} bills past their date', d.overdue.bills)}</Link>} />
        </Stats>

        <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">{tr('Billed and received, month by month')}</h2><Key items={[[tr('Billed'), 'var(--c1)'], [tr('Received'), 'var(--c2)']]} /></div>
            <div className="h-72"><ResponsiveContainer>
              <BarChart data={d.months} barGap={2} margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="label" tickFormatter={(m) => say(m)} {...axis} /><YAxis {...axis} axisLine={false} width={54} tickFormatter={shortMoney} />
                <Tooltip cursor={{ fill: 'var(--sunk)', opacity: 0.6 }} content={({ active, payload }) => active && payload?.length ? <Tip title={say(payload[0].payload.label)} rows={[[tr('Billed'), money(payload[0].payload.billed), 'var(--c1)'], [tr('Received'), money(payload[0].payload.collected), 'var(--c2)']]} /> : null} />
                <Bar dataKey="billed" fill="var(--c1)" radius={[4, 4, 0, 0]} maxBarSize={30} animationDuration={600}><LabelList dataKey="billed" position="top" formatter={(v: any) => Number(v) ? shortMoney(Number(v)) : ''} fill="var(--mute)" fontSize={12} /></Bar>
                <Bar dataKey="collected" fill="var(--c2)" radius={[4, 4, 0, 0]} maxBarSize={30} animationDuration={600} />
              </BarChart>
            </ResponsiveContainer></div>
            <details className="mt-2 text-sm"><summary className="w-fit rounded text-mute hover:text-ink">{tr('Show the numbers')}</summary><table className="num mt-2 w-full max-w-md text-left"><thead className="text-mute"><tr><th>{tr('Month')}</th><th>{tr('Billed')}</th><th>{tr('Received')}</th></tr></thead><tbody>{d.months.map((m) => <tr key={say(m.label)}><td>{say(m.label)}</td><td>{money(m.billed)}</td><td>{money(m.collected)}</td></tr>)}</tbody></table></details>
          </Card>
          <TodoCard t={d.todo} />
        </div>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3"><div><h2 className="text-lg">{tr('What each machine earns')}</h2><p className="text-mute">{tr('Bars show income split into running cost and what is left.')}</p></div><div className="flex items-center gap-4"><Key items={[[tr('Running cost'), 'var(--c2)'], [tr('Left over'), 'var(--c1)']]} />{!native && <a href={`/api/reports/machines.csv?period=${period}`}><Button look="soft" size="sm" icon={Download}>{tr('CSV')}</Button></a>}</div></div>
          <MachineTable rows={d.machines} />
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-lg">{tr('Dues by village')}</h2><div className="flex gap-2">{!native && <a href="/api/reports/dues.csv"><Button look="soft" size="sm" icon={Download}>{tr('CSV')}</Button></a>}<Link to="/app/map" search={{ show: 'dues' } as never}><Button look="soft" size="sm">{tr('See on the map')}</Button></Link></div></div>
            <ul className="grid gap-2.5">{d.villages.slice(0, 7).map((v) => <li key={v.id} className="grid grid-cols-[104px_1fr_auto] items-center gap-3"><span className="truncate font-medium">{say(v.name)}</span><span className="h-3 rounded-full bg-sunk"><span className="block h-full rounded-full bg-(--c4)" style={{ width: `${(v.dues / d.villages[0].dues) * 100}%` }} /></span><span className="num font-semibold">{money(Math.round(v.dues))}</span></li>)}</ul>
          </Card>
          <Card className="p-5">
            <h2 className="text-lg">{tr('Diesel to check')}</h2><p className="mb-3 text-mute">{tr('Jobs that burned over 25% more than the machine usually does.')}</p>
            {d.diesel_flags.length ? <ul className="divide-y">{d.diesel_flags.map((f) => <li key={f.ticket_no} className="flex items-center justify-between gap-3 py-2.5"><div><p className="font-medium">{say(f.machine)}</p><p className="text-sm text-mute">{tr('Ticket {0}, {1}, {2}', f.ticket_no, f.operator, day(f.day))}</p></div><div className="text-right"><p className="num font-semibold">{tr('{0} L/hour', num(f.litres_per_hour, 1))}</p><p className="num text-sm text-mute">{tr('usually {0}', num(f.usual, 1))}</p></div></li>)}</ul> : <Empty icon={Fuel} title={tr('Nothing unusual')}>{tr('Diesel use matches the work in this period.')}</Empty>}
          </Card>
        </div>
      </div>
    )}</Load>
  )
}

function TodoCard({ t }: { t: Todo }) {
  const rows = [
    { n: t.requests, text: tr('new requests to answer'), to: '/app/requests', icon: Inbox }, { n: t.waiting, text: tr('bookings waiting for a time'), to: '/app/bookings', icon: Ticket }, { n: t.jobs_today, text: tr('jobs on the board today'), to: '/app/schedule', icon: Tractor },
    { n: t.late_tools, text: tr('small tools not returned'), to: '/app/tools', icon: SprayCan }, { n: t.breakdowns, text: tr('machines broken down'), to: '/app/workshop', icon: Wrench }, { n: t.low_parts, text: tr('spare parts running low'), to: '/app/workshop', icon: PackageOpen },
  ]
  return (
    <Card className="p-5"><h2 className="mb-2 text-lg">{tr('Needs attention')}</h2>
      <ul className="divide-y">{rows.map(({ n, text, to, icon: Icon }) => <li key={text}><Link to={to} className={cn('group flex items-center gap-3 py-2.5', !n && 'text-mute')}><Icon className="size-[18px] text-mute" /><span><strong className="num font-head text-lg">{n}</strong> {text}</span><ChevronRight className="ml-auto size-4 text-mute transition-transform group-hover:translate-x-0.5" /></Link></li>)}</ul>
    </Card>
  )
}

function MachineTable({ rows }: { rows: Machine[] }) {
  const top = Math.max(1, ...rows.map((m) => Math.max(m.income, m.cost)))
  return (
    <div tabIndex={0} className="overflow-x-auto"><table className="w-full min-w-[860px] text-left">
      <thead className="bg-sunk/70 text-sm text-mute"><tr>{[tr('Machine'), tr('Income'), '', tr('Diesel'), tr('Operator'), tr('Repairs'), tr('Left over'), 'EMI', tr('Busy')].map((h, i) => <th key={i} className="px-4 py-2.5 font-semibold">{h || <span className="sr-only">{tr('Chart')}</span>}</th>)}</tr></thead>
      <tbody className="num divide-y">{rows.map((m) => (
        <tr key={m.id} className="[&>td]:px-4 [&>td]:py-2.5"><td className="whitespace-nowrap font-medium">{say(m.name)} {m.status === 'down' && <Badge tone="bad" icon={AlertTriangle}>{tr('Down')}</Badge>}<p className="text-sm font-normal text-mute">{tr('{0} jobs', m.jobs)}</p></td><td className="font-semibold">{money(Math.round(m.income))}</td>
          <td className="w-56"><span className="flex h-3.5 gap-0.5" title={tr('Cost {0}, left over {1}', money(Math.round(m.cost)), money(Math.round(m.profit)))}><span className="rounded-l-[4px] bg-(--c2)" style={{ width: `${(m.cost / top) * 100}%` }} /><span className="rounded-r-[4px] bg-(--c1)" style={{ width: `${(Math.max(0, m.profit) / top) * 100}%` }} /></span></td>
          <td>{money(Math.round(m.diesel))}</td><td>{money(Math.round(m.operator_pay))}</td><td>{money(Math.round(m.repairs))}</td><td className={cn('font-semibold', m.profit < 0 && 'text-brick')}>{money(Math.round(m.profit))}</td><td>{m.emi ? money(m.emi) : <span className="text-mute">{tr('None')}</span>}</td><td>{num(m.busy_pct, 0)}%</td></tr>
      ))}</tbody>
    </table></div>
  )
}
