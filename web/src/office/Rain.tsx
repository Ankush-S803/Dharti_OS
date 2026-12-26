import { useQuery } from '@tanstack/react-query'
import { BellRing, CloudRain, CloudSun, Droplets, Play, Square, Sprout, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { addDays, api, day, isoDay, month, num } from '@/lib/api'
import { axis, Tip } from '@/ui/charts'
import { Button, Card, cn, Load, PageHead, Pills, Select } from '@/ui/kit'
import { tr, trx } from '@/lib/tr'

type Live = { day: string; mm: number; chance: number }
type Month = {
  year: number; month: number; from: string; to: string; chance: number; heavy_chance: number; wet_days: number; mm: number; dry_mm: number; wet_mm: number; wettest: { year: number; mm: number }; weeks: { from: number; to: number; chance: number }[]; live: Live[]
  now: null | { mm: number; wet_days: number; days_left: number; chance: number; source: 'record' | 'live'; day: string | null }
}
type Year = { months: Month[]; years: number; first_year: number; test_years: string; test_weeks: number; accuracy: number; always_no: number }
const pct = (n: number) => `${Math.round(n * 100)}%`
const NEXT = ['1', '3', '6', '12'] as const

export default function Rain() {
  const [tab, setTab] = useState<'months' | 'sowing'>('months')
  return (
    <>
      <PageHead title={tr('Rain')} note={tab === 'months' ? tr('The chance of rain in Indore for this month and the months ahead.') : tr('Farmers sow after about 100 mm of monsoon rain. Everyone calls that same week, so we look ahead.')}><Pills label={tr('Show')} value={tab} onChange={setTab} options={[['months', tr('Any month')], ['sowing', tr('Sowing rain in June')]]} /></PageHead>
      {tab === 'months' ? <Months /> : <Sowing />}
    </>
  )
}

function Months() {
  const q = useQuery({ queryKey: ['rain', 'months'], queryFn: () => api<Year>('/rain/months'), staleTime: 300_000 }), [ahead, setAhead] = useState<(typeof NEXT)[number]>('6'), [pick, setPick] = useState(0)
  return (
    <Load q={q}>{(d) => {
      const list = d.months.slice(0, Number(ahead)), at = Math.min(pick, list.length - 1), m = list[at], rows = list.map((x) => ({ ...x, name: month(x.year, x.month), show: x.now ? x.now.chance : x.chance }))
      return (
        <div className="grid items-start gap-4 xl:grid-cols-[1.6fr_1fr]">
          <div className="grid gap-4"><Card className="p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <Pills label={tr('How many months?')} value={ahead} onChange={(v) => { setAhead(v); setPick(0) }} options={NEXT.map((n) => [n, n === '1' ? tr('This month') : tr('{0} months', n)])} />
              <Select aria-label={tr('Month')} className="w-44" value={at} onChange={(e) => setPick(Number(e.target.value))}>{list.map((x, i) => <option key={i} value={i}>{month(x.year, x.month, true)} {x.year}</option>)}</Select>
            </div>
            <p className="font-semibold">{tr('Chance of at least one rainy day')}</p>
            <div className="h-64"><ResponsiveContainer><BarChart data={rows} margin={{ top: 22, right: 4, left: 0, bottom: 0 }} onClick={(e) => { if (e?.activeTooltipIndex != null) setPick(Number(e.activeTooltipIndex)) }} className="cursor-pointer">
              <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="name" {...axis} interval={0} /><YAxis {...axis} axisLine={false} width={44} domain={[0, 1]} ticks={[0, 0.5, 1]} tickFormatter={pct} />
              <Tooltip cursor={{ fill: 'var(--sunk)', opacity: 0.6 }} content={({ active, payload }) => { const x = payload?.[0]?.payload as (typeof rows)[number] | undefined; return active && x ? <Tip title={`${month(x.year, x.month, true)} ${x.year}`} rows={[[tr('Chance'), pct(x.show), 'var(--c3)'], [tr('Usual rain'), tr('{0} mm', num(x.mm, 1))], [tr('Rainy days'), num(x.wet_days, 1)]]} /> : null }} />
              <Bar dataKey="show" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}><LabelList dataKey="show" position="top" formatter={(v: any) => pct(Number(v))} fill="var(--ink)" fontSize={13} fontWeight={600} />{rows.map((_, i) => <Cell key={i} fill="var(--c3)" fillOpacity={i === at ? 1 : 0.42} />)}</Bar>
            </BarChart></ResponsiveContainer></div>
            <details className="mt-2 text-sm"><summary className="w-fit rounded text-mute hover:text-ink">{tr('Show the numbers')}</summary><div tabIndex={0} className="overflow-x-auto"><table className="num mt-2 w-full min-w-[480px] text-left [&_td]:py-1"><thead className="text-mute"><tr>{[tr('Month'), tr('Chance'), tr('Usual rain'), tr('Rainy days'), tr('Chance of heavy rain')].map((h) => <th key={h} className="font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y">{rows.map((x, i) => <tr key={i}><td>{month(x.year, x.month, true)} {x.year}</td><td>{pct(x.show)}</td><td>{tr('{0} mm', num(x.mm, 1))}</td><td>{num(x.wet_days, 1)}</td><td>{pct(x.heavy_chance)}</td></tr>)}</tbody></table></div></details>
          </Card>
          <Card className="px-5 py-4"><p className="font-semibold">{tr('How good is this?')}</p><p className="mt-1 text-mute">{trx('Learned from every day of Indore rain since {0}. On {1} weeks it had never seen, it was right about rain or no rain {2} of the time. Always saying “no rain” is right {3}.', d.first_year, num(d.test_weeks), <strong className="text-ink">{pct(d.accuracy)}</strong>, pct(d.always_no))}</p></Card></div>
          <One m={m} years={d.years} />
        </div>
      ) }}</Load>
  )
}

function One({ m, years }: { m: Month; years: number }) {
  const n = m.now, chance = n ? n.chance : m.chance, wet = chance >= 0.5
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3"><div><p className="text-mute">{n ? tr('Rain in the {0} days left of {1}', n.days_left, `${month(m.year, m.month, true)} ${m.year}`) : tr('Rain in {0}', `${month(m.year, m.month, true)} ${m.year}`)}</p><p className="font-head text-4xl font-bold">{pct(chance)}</p></div><span className={cn('grid size-11 place-items-center rounded-xl', wet ? 'bg-sky-soft text-sky' : 'bg-haldi-soft text-haldi-ink')}>{wet ? <CloudRain className="size-6" /> : <CloudSun className="size-6" />}</span></div>
      <p className="mt-0.5 text-mute">{n?.source === 'live' ? tr('From the live weather forecast. The most likely day is {0}.', day(n.day!)) : n ? tr('From the same days in {0} years.', years) : tr('It rained in {0} of {1} years.', Math.round(m.chance * years), years)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 [&>div]:rounded-xl [&>div]:bg-sunk [&>div]:px-3 [&>div]:py-2 [&_dd]:font-semibold [&_dt]:text-sm [&_dt]:text-mute">
        <div><dt>{tr('Usual rain')}</dt><dd className="num">{tr('{0} mm', num(m.mm, 1))}</dd></div><div><dt>{tr('Dry year to wet year')}</dt><dd className="num">{tr('{0} to {1} mm', num(m.dry_mm, 0), num(m.wet_mm, 0))}</dd></div>
        <div><dt>{tr('Rainy days')}</dt><dd className="num">{num(m.wet_days, 1)}</dd></div><div><dt>{n ? tr('Fallen so far') : tr('Wettest')}</dt><dd className="num">{n ? tr('{0} mm', num(n.mm, 1)) : tr('{0} mm in {1}', num(m.wettest.mm, 0), m.wettest.year)}</dd></div>
      </dl>
      <p className="mb-1.5 mt-4 font-semibold">{tr('Week by week')}</p>
      <ul className="grid gap-1.5">{m.weeks.map((w) => <li key={w.from} className="grid grid-cols-[88px_1fr_44px] items-center gap-3"><span className="num text-mute">{tr('{0} to {1}', w.from, w.to)}</span><span className="h-2.5 rounded-full bg-sunk"><span className="block h-full rounded-full bg-(--c3)" style={{ width: pct(w.chance) }} /></span><span className="num text-right font-semibold">{pct(w.chance)}</span></li>)}</ul>
      {m.live.length > 0 && <><p className="mb-1.5 mt-4 flex items-center gap-2 font-semibold"><Droplets className="size-4 text-sky" />{tr('Live forecast')}</p><ul className="flex gap-1.5 overflow-x-auto pb-1" tabIndex={0} aria-label={tr('Live forecast')}>{m.live.map((x) => <li key={x.day} className={cn('num min-w-16 rounded-xl px-2 py-1.5 text-center text-sm', x.chance >= 50 ? 'bg-sky-soft text-sky' : 'bg-sunk')}><span className="block">{day(x.day)}</span><strong className="block text-base">{x.chance}%</strong><span>{tr('{0} mm', num(x.mm, 1))}</span></li>)}</ul></>}
      {m.heavy_chance >= 0.5 && <p className="mt-4 flex gap-2 rounded-xl bg-haldi-soft px-3 py-2 text-haldi-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" />{tr('Keep spare days: in {0} of years a day of heavy rain stopped field work.', pct(m.heavy_chance))}</p>}
    </Card>
  )
}

type Season = {
  year: number; target: number; total: number; days: { day: string; mm: number; total: number }[]; crossed_on: string | null; forecast: null | { early: string; likely: string; late: string; chance_7_days: number; alert: boolean }
  drill_waiting: number; drills: number; years: number[]
  history: { years: number; test_seasons: number; error_days: number; calendar_error_days: number; alert_accuracy: number; alert_always_no: number; range_coverage: number; usual_day: string; early_day: string; late_day: string }
}
const LENGTH = 45                        // 1 June to 15 July

/** Which day the season's rain passes 100 mm, from a trained model. */
function Sowing() {
  const [year, setYear] = useState(isoDay().slice(5) >= '06-01' ? Number(isoDay().slice(0, 4)) : Number(isoDay().slice(0, 4)) - 1), [step, setStep] = useState(18), [playing, setPlaying] = useState(false), on = addDays(`${year}-06-01`, step)
  const q = useQuery({ queryKey: ['rain', on], queryFn: () => api<Season>(`/rain?day=${on}`), placeholderData: (old) => old, staleTime: 300_000 })
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setStep((s) => { if (s >= LENGTH - 1) { setPlaying(false); return s } return s + 1 }), 450)
    return () => clearInterval(t)
  }, [playing])
  return (
    <Load q={q}>{(d) => {
      const at = new Map(d.days.map((x) => [x.day, x])), chart = Array.from({ length: LENGTH }, (_, i) => { const iso = addDays(`${d.year}-06-01`, i); return { day: iso, total: at.get(iso)?.total ?? null, mm: at.get(iso)?.mm } }), f = d.forecast
      return <div className="grid items-start gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><p className="text-mute">{tr('Rain since 1 June, on {0}', day(on, true))}</p><p className="font-head text-3xl font-bold">{num(d.total, 1)} <span className="text-lg font-semibold text-mute">{tr('of {0} mm', d.target)}</span></p></div>
            <div className="flex gap-2"><Select aria-label={tr('Year')} className="h-10 w-28" value={year} onChange={(e) => { setYear(Number(e.target.value)); setPlaying(false) }}>{d.years.toReversed().map((y) => <option key={y}>{y}</option>)}</Select><Button look={playing ? 'danger' : 'soft'} icon={playing ? Square : Play} onClick={() => { if (!playing && step >= LENGTH - 1) setStep(0); setPlaying(!playing) }}>{playing ? tr('Stop') : tr('Play the season')}</Button></div></div>
          <div className="h-72"><ResponsiveContainer><AreaChart data={chart} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="day" {...axis} tickFormatter={(v) => day(v)} interval={6} /><YAxis {...axis} axisLine={false} width={44} domain={[0, (max: number) => Math.max(120, Math.ceil(max / 20) * 20)]} />
            <Tooltip content={({ active, payload }) => active && payload?.[0]?.payload.total != null ? <Tip title={day(payload[0].payload.day, true)} rows={[[tr('Total'), tr('{0} mm', num(payload[0].payload.total, 1)), 'var(--c3)'], [tr('That day'), tr('{0} mm', num(payload[0].payload.mm ?? 0, 1))]]} /> : null} />
            <ReferenceLine y={d.target} stroke="var(--c2)" strokeWidth={2} strokeDasharray="6 5" label={{ value: tr('100 mm: sowing can start'), position: 'insideTopLeft', fill: 'var(--ink)', fontSize: 13, fontWeight: 600 }} />
            <Area type="monotone" dataKey="total" stroke="var(--c3)" strokeWidth={2.5} fill="var(--c3)" fillOpacity={0.18} isAnimationActive={false} connectNulls={false} />
          </AreaChart></ResponsiveContainer></div>
          <label className="mt-3 block text-sm text-mute">{tr('Go to a day')}{' '}<input type="range" min={0} max={LENGTH - 1} value={step} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)) }} className="mt-1 w-full accent-(--brand)" aria-valuetext={day(on)} /></label>
        </Card>
        <div className="grid gap-4">
          <Card className={cn('p-5', f?.alert && 'border-haldi bg-haldi-soft')}>
            {d.crossed_on ? <><p className="flex items-center gap-2 font-semibold text-brand"><Sprout className="size-5" />{tr('100 mm crossed')}</p><p className="mt-1 font-head text-3xl font-bold">{day(d.crossed_on, true)}</p><p className="text-mute">{tr('Sowing starts now. Expect every village to call.')}</p></>
              : f ? <><p className={cn('flex items-center gap-2 font-semibold', f.alert ? 'text-haldi-ink' : 'text-sky')}>{f.alert ? <BellRing className="size-5" /> : <CloudRain className="size-5" />}{f.alert ? tr('The rush is close') : tr('Not yet')}</p><p className="mt-1 font-head text-3xl font-bold">{day(f.likely)}</p><p>{tr('Most likely day for 100 mm. It could be any day from {0} to {1}.', day(f.early), day(f.late))}</p>
                <div className="mt-3"><div className="flex justify-between text-sm"><span>{tr('Chance within 7 days')}</span><strong className="num">{pct(f.chance_7_days)}</strong></div><div className="mt-1 h-2.5 rounded-full bg-sunk"><div className="h-full rounded-full bg-(--c3) transition-[width] duration-300" style={{ width: pct(f.chance_7_days) }} /></div></div></>
              : <p className="text-mute">{tr('No rain records for this season yet.')}</p>}
            <p className="mt-3 border-t pt-3">{tr('{0} seed drills working, {1} drill bookings waiting.', d.drills, d.drill_waiting)}</p>
          </Card>
          <Card className="px-5 py-4"><p className="font-semibold">{tr('How good is this forecast?')}</p><ul className="mt-1 grid gap-1 text-mute"><li>{tr('Learned from Indore rain, 1940 to 2005. Tested on the {0} seasons after that.', d.history.test_seasons)}</li><li>{trx('The date is off by {0} on average. Guessing from the calendar is off by {1}.', <strong className="text-ink">{tr('{0} days', num(d.history.error_days, 1))}</strong>, num(d.history.calendar_error_days, 1))}</li><li>{trx('The 7-day warning is right {0} of days. Always saying “no” gets {1}%.', <strong className="text-ink">{pct(d.history.alert_accuracy)}</strong>, Math.round(d.history.alert_always_no * 100))}</li><li>{tr('In {0} years, the usual day is {1}.', d.history.years, d.history.usual_day)}</li></ul></Card>
        </div>
      </div>
    }}</Load>
  )
}
