import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api, clock, isoDay, money, weekday } from '@/lib/api'
import { Card, Load, PageHead, Pills, Select } from '@/ui/kit'
import { MapView, popupHtml, type Line, type Pin } from '@/ui/MapView'
import { say, tr } from '@/lib/tr'

type Village = { id: number; name: string; lat: number; lng: number; farmers: number; dues: number; waiting: number; jobs: number }
type Stop = { machine_id: number; machine: string; ticket_no: number; farmer: string; village: string; lat: number; lng: number; service: string; start: string; end: string; status: string }
type Data = { base: [number, number]; villages: Village[]; stops: Stop[]; busy_days: string[] }
type Show = 'routes' | 'waiting' | 'dues'
const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)']
const HEX = ['#2a7f4f', '#d18a00', '#3a6ec2', '#b8472f']

export default function MapPage() {
  const [show, setShow] = useState<Show>(() => (new URLSearchParams(location.search).get('show')?.replaceAll('"', '') as Show) || 'routes'), [date, setDate] = useState(isoDay())
  const q = useQuery({ queryKey: ['map', date], queryFn: () => api<Data>(`/map?day=${date}`), placeholderData: (old) => old })
  return (
    <>
      <PageHead title={tr('Map')} note={tr('Where the machines go, who is waiting, and where money is stuck.')}><Pills label={tr('Show')} value={show} onChange={setShow} options={[['routes', tr('Day routes')], ['waiting', tr('Waiting')], ['dues', tr('Dues')]]} />
        {show === 'routes' && <Select aria-label={tr('Day')} className="w-44" value={date} onChange={(e) => setDate(e.target.value)}>{[...new Set([isoDay(), ...(q.data?.busy_days ?? [])])].sort().map((d) => <option key={d} value={d}>{d === isoDay() ? tr('Today') : weekday(d)}</option>)}</Select>}</PageHead>
      <Load q={q}>{(d) => <Inside d={d} show={show} />}</Load>
    </>
  )
}

function Inside({ d, show }: { d: Data; show: Show }) {
  const teams = useMemo(() => [...Map.groupBy(d.stops, (s) => s.machine_id).values()], [d])
  const { pins, lines } = useMemo(() => {
    const [lat, lng] = d.base, yard: Pin = { id: 'yard', lat, lng, size: 30, color: '#18221b', text: 'D', label: tr('Dharti yard'), popup: popupHtml(tr('Dharti yard'), [tr('Every machine starts here')]) }
    if (show === 'routes') return {
      pins: [yard, ...teams.flatMap((t, i) => t.map((s, n): Pin => ({ id: `${s.ticket_no}`, lat: s.lat, lng: s.lng, size: 26, color: HEX[i % 4], text: String(n + 1), label: tr('{0}, stop {1}, {2}', s.machine, n + 1, s.village), popup: popupHtml(tr('Ticket {0}, {1}', s.ticket_no, s.village), [s.farmer, s.service, tr('{0} to {1}', clock(s.start), clock(s.end))]) })))],
      lines: teams.map((t, i): Line => ({ id: String(t[0].machine_id), color: HEX[i % 4], points: [[lng, lat], ...t.map((s): [number, number] => [s.lng, s.lat])] })),
    }
    const key = show, top = Math.max(1, ...d.villages.map((v) => v[key]))
    return { lines: [] as Line[], pins: [yard, ...d.villages.filter((v) => v[key] > 0).map((v): Pin => ({ id: v.id, lat: v.lat, lng: v.lng, size: 16 + 34 * Math.sqrt(v[key] / top), color: show === 'dues' ? 'rgb(184 71 47 / .82)' : 'rgb(209 138 0 / .88)', text: show === 'waiting' ? String(v.waiting) : undefined, label: v.name, popup: popupHtml(v.name, [tr('{0} farmers', v.farmers), tr('{0} waiting', v.waiting), tr('{0} to collect', money(Math.round(v.dues)))]) }))] }
  }, [d, show, teams])
  const ranked = show !== 'routes' ? d.villages.filter((v) => v[show] > 0).toSorted((a, b) => b[show] - a[show]) : []
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_330px]">
      <MapView pins={pins} lines={lines} fit className="h-[calc(100dvh-220px)] min-h-[460px] border" />
      <Card className="max-h-[calc(100dvh-220px)] min-h-60 overflow-y-auto p-5">
        {show === 'routes' ? <><h2 className="text-lg">{teams.length ? tr('Routes') : tr('No jobs on this day')}</h2>{!teams.length && <p className="text-mute">{tr('Plan the waiting bookings, or choose another day.')}</p>}
          <ul className="mt-3 grid gap-4">{teams.map((t, i) => <li key={t[0].machine_id}><p className="flex items-center gap-2 font-semibold"><span className="size-3 rounded-full" style={{ background: COLORS[i % 4] }} />{say(t[0].machine)}</p><ol className="ml-1.5 mt-1 border-l-2 pl-4" style={{ borderColor: COLORS[i % 4] }}>{t.map((s, n) => <li key={s.ticket_no} className="py-1"><span className="font-medium">{n + 1}. {say(s.village)}</span> <span className="num text-sm text-mute">{clock(s.start)}</span><p className="text-sm text-mute">{tr('{0}, ticket {1}', s.farmer, s.ticket_no)}</p></li>)}</ol></li>)}</ul></>
          : <><h2 className="text-lg">{show === 'dues' ? tr('Most to collect') : tr('Most people waiting')}</h2><ol className="mt-2 divide-y">{ranked.map((v) => <li key={v.id} className="flex justify-between py-2"><span className="font-medium">{say(v.name)}</span><span className="num font-semibold">{show === 'dues' ? money(Math.round(v.dues)) : v.waiting}</span></li>)}</ol>{!ranked.length && <p className="text-mute">{tr('Nothing to show. That\'s good.')}</p>}</>}
      </Card>
    </div>
  )
}
