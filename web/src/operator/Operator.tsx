import { useNavigate, useSearch } from '@tanstack/react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, ArrowLeft, Camera, Check, CloudOff, CloudUpload, Eraser, Footprints, Fuel, MapPinned, OctagonPause, Phone, Play, Signature, Smartphone, Tractor } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { clock, day, isoDay, money, num } from '@/lib/api'
import { native } from '@/lib/native'
import { signOut, useMe } from '@/lib/session'
import { acresOf } from '@/office/Farmers'
import { Badge, Button, Card, cn, Empty, Field, Input, Modal, Select, STATUS } from '@/ui/kit'
import { Frame } from '@/ui/Frame'
import { SlotName } from '@/ui/Slot'
import { Inside as PhoneApp } from '@/pages/GetApp'
import { db, estimate, merge, record, sync, type Action, type Job } from './store'
import { say } from '@/lib/tr'

type Do = (type: Action['type'], body: Record<string, any>) => Promise<void>
const clean = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')

export default function Operator() {
  const me = useMe()!, { t } = useTranslation(), go = useNavigate(), phone = (useSearch({ strict: false }) as { tab?: string }).tab === 'phone' && !native, [openId, setOpenId] = useState<number>(), [online, setOnline] = useState(navigator.onLine), [sending, setSending] = useState(false)
  const jobs = useLiveQuery(() => db.jobs.where({ user: me.id }).toArray(), [me.id]), actions = useLiveQuery(() => db.actions.where({ user: me.id }).sortBy('seq'), [me.id]) ?? []
  const [loaded, setLoaded] = useState(false), list = useMemo(() => merge(jobs ?? [], actions), [jobs, actions]), job = list.find((j) => j.booking_id === openId), waiting = actions.filter((a) => !a.error).length

  useEffect(() => {
    let live = true
    const go = async () => { setSending(true); try { await sync(me.id); if (live) setOnline(true) } catch (e: any) { if (live) setOnline(e.status !== 0 && navigator.onLine) } finally { if (live) { setSending(false); setLoaded(true) } } }
    const off = () => setOnline(false), seen = () => { if (!document.hidden) go() }
    go()
    const timer = setInterval(go, 20_000)
    addEventListener('online', go); addEventListener('offline', off); document.addEventListener('visibilitychange', seen)
    navigator.storage?.persist?.()
    return () => { live = false; clearInterval(timer); removeEventListener('online', go); removeEventListener('offline', off); document.removeEventListener('visibilitychange', seen) }
  }, [me.id])

  const save: Do = (type, body) => record(me.id, type, job?.booking_id, body)
  const today = list.filter((j) => j.status !== 'done' && j.start.slice(0, 10) <= isoDay()), later = list.filter((j) => j.status !== 'done' && j.start.slice(0, 10) > isoDay()), done = list.filter((j) => j.status === 'done')
  const groups = ([['op.today', today], ['op.later', later], ['op.done', done]] as const).filter(([, rows]) => rows.length)
  return (
    <Frame items={[{ key: 'jobs', name: t('op.jobs'), icon: Tractor, count: today.length }, ...(native ? [] : [{ key: 'phone' as const, name: t('op.phone'), icon: Smartphone }])]} value={phone ? 'phone' : 'jobs'}
      onPick={(k) => { setOpenId(undefined); go({ to: '/operator', search: (k === 'phone' ? { tab: k } : {}) as never }) }} onOut={() => waiting ? toast.error(t('op.waitingSync', { count: waiting })) : signOut()}>
      {phone ? <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6"><PhoneApp /></main> : <main className={cn('mx-auto px-4 pb-8 pt-4 text-[17px] sm:px-6 lg:text-base', job ? 'max-w-5xl' : 'max-w-6xl')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">{job ? <Button look="plain" icon={ArrowLeft} className="-ml-3" onClick={() => setOpenId(undefined)}>{t('op.jobs')}</Button> : <h1 className="text-[26px]">{t('op.jobs')}</h1>}
      <div role="status" className={cn('flex items-center gap-2 rounded-xl px-3 py-1.5 text-[15px] font-semibold', !online ? 'bg-haldi-soft text-haldi-ink' : 'bg-brand-soft text-brand')}>{!online ? <CloudOff className="size-5 shrink-0" /> : waiting ? <CloudUpload className="size-5 shrink-0" /> : <Check className="size-5 shrink-0" />}<span className="flex-1">{!online ? t('op.offline') : waiting ? t(sending ? 'op.sending' : 'op.waitingSync', { count: waiting }) : t('op.allSent')}</span>{waiting > 0 && <span className="num rounded-full bg-card px-2.5 text-ink">{waiting}</span>}</div></div>
      {actions.filter((a) => a.error).map((a) => <div key={a.id} role="alert" className="mb-3 rounded-xl bg-brick-soft px-4 py-3 text-brick"><p className="font-semibold">{t('op.problem')}</p><p>{a.error}</p><Button look="soft" size="sm" className="mt-2" onClick={() => db.actions.delete(a.seq!)}>{t('op.discard')}</Button></div>)}
      <AnimatePresence mode="wait" initial={false}>{job ? (
        <motion.div key={job.booking_id} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }} transition={{ duration: 0.18 }}><Work job={job} act={save} /></motion.div>
      ) : (
        <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
          {!jobs || (!loaded && !list.length) ? <div className="skeleton h-32 rounded-2xl" /> : !list.length ? <Card><Empty icon={Tractor} title={t('op.noJobs')}>{t('op.noJobsNote')}</Empty></Card>
            : <div className="grid gap-5 lg:auto-cols-fr lg:grid-flow-col">{groups.map(([title, rows]) => <section key={title}><h2 className="mb-2 flex items-center gap-2 text-lg">{t(title)}<span className="num rounded-full bg-sunk px-2 font-sans text-sm text-mute">{rows.length}</span></h2><ul className={cn('grid gap-2.5', groups.length === 1 && 'lg:grid-cols-2')}>{rows.map((j) => <li key={j.booking_id}><button onClick={() => { setOpenId(j.booking_id); scrollTo(0, 0) }} className="h-full w-full rounded-xl border bg-card px-4 py-3 text-left shadow-lift transition hover:border-brand active:scale-[.99]"><JobHead j={j} /></button></li>)}</ul></section>)}</div>}
        </motion.div>
      )}</AnimatePresence></main>}
    </Frame>
  )
}

function JobHead({ j }: { j: Job }) {
  const { t, i18n } = useTranslation(), hi = i18n.language === 'hi', signing = j.status === 'in_progress' && j.ended_at
  return <div><div className="flex items-start justify-between gap-2"><p className="num font-head text-2xl font-bold">{clock(j.start)}{j.start.slice(0, 10) !== isoDay() && <span className="ml-2 text-base text-mute">{day(j.start)}</span>}</p><Badge tone={signing ? 'warn' : STATUS[j.status][1]}>{signing ? t('op.sign') : t(`status.${j.status}`)}</Badge></div><p className="text-lg font-semibold">{j.farmer}, {hi ? j.village_hi : j.village}</p><p className="text-mute">{hi ? j.service_hi : j.service}, {num(j.area_acres)} {t('op.acres')}, {say(j.field)}</p>{j.slot !== 'any' && <p className="text-sm font-medium text-haldi-ink"><SlotName slot={j.slot} /></p>}</div>
}

function Work({ job: j, act }: { job: Job; act: Do }) {
  const { t } = useTranslation(), [box, setBox] = useState<'pause' | 'diesel' | 'broken'>(), short = !j.started_at        // the start step is as tall as the job itself, the later ones are taller
  return (
    <div className={cn('grid gap-3 lg:grid-cols-2', !short && 'lg:grid-rows-[auto_auto_1fr]')}>
      <Card className="p-4"><JobHead j={j} /><p className="mt-2 text-mute">{j.machines.map((m) => m.name).join(' + ')}</p><div className="mt-3 grid grid-cols-2 gap-2.5"><a href={`tel:${j.phone}`}><Button look="soft" size="lg" icon={Phone} className="w-full">{t('op.call')}</Button></a><a href={`https://www.google.com/maps/dir/?api=1&destination=${j.lat},${j.lng}`} target="_blank" rel="noreferrer"><Button look="soft" size="lg" icon={MapPinned} className="w-full">{t('op.route')}</Button></a></div></Card>
      {j.pauses.length > 0 && <Card className="px-4 py-3">{j.pauses.map((p, i) => <p key={i} className="flex justify-between py-0.5"><span>{t(`op.${p.reason}`)}</span><span className="num text-mute">{p.minutes} {t('op.min')}</span></p>)}</Card>}
      <div className={cn('lg:col-start-2 lg:row-start-1', !short && 'lg:row-span-3')}>{j.status === 'done' ? <Card className="grid h-full place-content-center p-6 text-center"><motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 15 }} className="mx-auto grid size-16 place-items-center rounded-full bg-brand text-brand-ink"><Check className="size-9" /></motion.span><p className="mt-3 font-head text-2xl font-bold">{t('op.allDone')}</p><p className="num mt-1 text-3xl font-bold">{money(estimate(j).total)}</p></Card>
        : j.ended_at ? <Sign j={j} act={act} /> : j.started_at ? <Finish j={j} act={act} /> : <Start j={j} act={act} />}</div>
      {j.status !== 'done' && <div className={cn('grid grid-cols-3 gap-2.5 self-start', short && 'lg:col-span-2')}>{([['pause', OctagonPause, 'op.pause'], ['diesel', Fuel, 'op.diesel'], ['broken', AlertTriangle, 'op.broken']] as const).map(([k, Icon, text]) => <button key={k} disabled={k === 'pause' && (!j.started_at || !!j.ended_at)} onClick={() => setBox(k)} className={cn('flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border bg-card p-2 text-center text-base font-semibold leading-tight active:scale-95 disabled:opacity-40', k === 'broken' && 'text-brick')}><Icon className="size-6" />{t(text)}</button>)}</div>}
      <Modal open={box === 'pause'} onClose={() => setBox(undefined)} title={t('op.why')}><PauseBox act={act} onClose={() => setBox(undefined)} /></Modal>
      <Modal open={box === 'diesel'} onClose={() => setBox(undefined)} title={t('op.diesel')}><DieselBox j={j} act={act} onClose={() => setBox(undefined)} /></Modal>
      <Modal open={box === 'broken'} onClose={() => setBox(undefined)} title={t('op.broken')}><BrokenBox j={j} act={act} onClose={() => setBox(undefined)} /></Modal>
    </div>
  )
}
const Step = ({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit: () => void }) => <Card className="flex h-full flex-col p-4"><h2 className="mb-3 text-xl">{title}</h2><form noValidate className="grid flex-1 content-between gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{children}</form></Card>
const BIG = 'num h-14 text-2xl font-bold'
const meterOk = (v: string) => /^\d{1,5}(\.\d)?$/.test(v)

function Start({ j, act }: { j: Job; act: Do }) {
  const { t } = useTranslation(), [m, setM] = useState(String(j.meter)), [bad, setBad] = useState('')
  return <Step title={t('op.start')} onSubmit={() => { if (!meterOk(m)) return setBad(t('op.need')); if (Number(m) < j.meter) return setBad(t('op.lowStart', { n: j.meter })); act('start', { meter: Number(m) }) }}><Field label={t('op.meterStart')} error={bad}>{(a) => <Input {...a} className={BIG} inputMode="decimal" value={m} onChange={(e) => { setM(clean(e.target.value)); setBad('') }} end={<span className="pr-3 text-base text-mute">h</span>} />}</Field><Button type="submit" size="lg" icon={Play} className="h-14 text-lg">{t('op.start')}</Button></Step>
}

function Finish({ j, act }: { j: Job; act: Do }) {
  const { t } = useTranslation(), [m, setM] = useState(''), [area, setArea] = useState(String(num(j.area_acres)).replaceAll(',', '')), [gps, setGps] = useState(false), [photo, setPhoto] = useState<string>(), [bad, setBad] = useState<{ m?: string; a?: string }>({})
  const send = () => { const n = Number(m), a = Number(area), e = { m: !meterOk(m) ? t('op.need') : n < j.meter_start! ? t('op.lowEnd', { n: j.meter_start }) : undefined, a: !(a > 0) ? t('op.need') : undefined }; setBad(e); if (!e.m && !e.a) act('finish', { meter: n, area: Math.round(a * 100) / 100, area_source: gps ? 'gps' : 'told', ...(photo && { photo }) }) }
  return <Step title={t('op.finish')} onSubmit={send}>
    <p className="-mt-2 text-mute">{t('op.since', { t: clock(j.started_at!) })}, {num(j.meter_start!, 1)} h</p>
    <Field label={t('op.meterEnd')} error={bad.m}>{(a) => <Input {...a} className={BIG} inputMode="decimal" value={m} onChange={(e) => { setM(clean(e.target.value)); setBad({}) }} end={<span className="pr-3 text-base text-mute">h</span>} />}</Field>
    <Field label={`${t('op.area')} (${t('op.acres')})`} error={bad.a}>{(a) => <Input {...a} className={BIG} inputMode="decimal" value={area} onChange={(e) => { setArea(clean(e.target.value)); setGps(false); setBad({}) }} />}</Field>
    <Walk onArea={(n) => { setArea(String(n)); setGps(true) }} />
    <Photo value={photo} set={setPhoto} />
    <Button type="submit" size="lg" icon={Check} className="h-14 text-lg">{t('op.finish')}</Button>
  </Step>
}

/** Walk the edge of the field; the phone's GPS works with no signal. */
function Walk({ onArea }: { onArea: (acres: number) => void }) {
  const { t } = useTranslation(), [on, setOn] = useState(false), [points, setPoints] = useState<[number, number][]>([]), [accuracy, setAccuracy] = useState(0), watch = useRef<number>(undefined)
  const stop = () => { if (watch.current !== undefined) navigator.geolocation.clearWatch(watch.current); watch.current = undefined; setOn(false) }
  useEffect(() => stop, [])
  const start = () => {
    if (!navigator.geolocation) { toast.error(t('op.gps')); return }
    setPoints([]); setOn(true)
    watch.current = navigator.geolocation.watchPosition(({ coords: c }) => { setAccuracy(Math.round(c.accuracy)); if (c.accuracy <= 25) setPoints((p) => { const z = p.at(-1), far = !z || Math.hypot((c.longitude - z[0]) * 102_700, (c.latitude - z[1]) * 111_000) > 4; return far ? [...p, [c.longitude, c.latitude]] : p }) }, () => { stop(); toast.error(t('op.gps')) }, { enableHighAccuracy: true, maximumAge: 0 })
  }
  const acres = Math.round(acresOf(points) * 100) / 100
  return on ? <div className="rounded-2xl bg-sky-soft p-4 text-sky"><p className="font-semibold">{t('op.walking')}</p><p>{t('op.points', { n: points.length, a: accuracy })}</p><p className="num font-head text-2xl font-bold text-ink">{num(acres)} {t('op.acres')}</p><Button look="soft" className="mt-2 w-full" onClick={() => { stop(); if (acres > 0) onArea(acres) }}>{t('op.stopWalk')}</Button></div> : <Button look="soft" size="lg" icon={Footprints} onClick={start}>{t('op.walk')}</Button>
}

/** Camera photos are 5 to 10 MB. Shrink them so they send on a weak signal. */
async function shrink(file: File) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.72)
}
function Photo({ value, set }: { value?: string; set: (v: string) => void }) {
  const { t } = useTranslation(), input = useRef<HTMLInputElement>(null)
  return <div><input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" aria-label={t('op.photo')} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { set(await shrink(f)) } catch { toast.error(t('op.retake')) } }} />{value && <img src={value} alt="" className="mb-2 h-40 w-full rounded-2xl object-cover" />}<Button look="soft" size="lg" icon={Camera} className="w-full" onClick={() => input.current?.click()}>{t(value ? 'op.retake' : 'op.photo')}</Button></div>
}

function Sign({ j, act }: { j: Job; act: Do }) {
  const { t } = useTranslation(), e = estimate(j), [name, setName] = useState(j.farmer), [ink, setInk] = useState(false), [bad, setBad] = useState(''), pad = useRef<HTMLCanvasElement>(null), last = useRef<[number, number] | null>(null)
  useEffect(() => { const c = pad.current!, r = c.getBoundingClientRect(); c.width = r.width * 2; c.height = r.height * 2; const g = c.getContext('2d')!; g.scale(2, 2); g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#12291d' }, [])
  const at = (x: React.PointerEvent): [number, number] => { const r = pad.current!.getBoundingClientRect(); return [x.clientX - r.left, x.clientY - r.top] }
  const move = (x: React.PointerEvent) => { if (!last.current) return; const g = pad.current!.getContext('2d')!, p = at(x); g.beginPath(); g.moveTo(...last.current); g.lineTo(...p); g.stroke(); last.current = p; setInk(true); setBad('') }
  return <Step title={t('op.checkBill')} onSubmit={() => { if (!ink || name.trim().length < 2) return setBad(t('op.needSign')); act('confirm', { name: name.trim(), signature: pad.current!.toDataURL('image/png') }) }}>
    <dl className="num grid grid-cols-[1fr_auto] gap-y-1 rounded-2xl bg-sunk p-4 [&>dd]:text-right"><dt className="text-mute">{num(e.qty)} {j.unit === 'hour' ? t('op.hours') : t('op.acres')} × {money(j.rate)}</dt><dd>{money(e.total)}</dd><dt className="font-head text-xl font-bold">{t('op.total')}</dt><dd className="font-head text-2xl font-bold">{money(e.total)}</dd></dl>
    <Field label={t('op.name')}>{(a) => <Input {...a} value={name} maxLength={60} onChange={(x) => setName(x.target.value)} />}</Field>
    <div><div className="mb-1 flex items-center justify-between"><span className="font-semibold">{t('op.signHere')}</span><Button look="plain" size="sm" icon={Eraser} onClick={() => { const c = pad.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setInk(false) }}>{t('op.clear')}</Button></div><canvas ref={pad} aria-label={t('op.signHere')} onPointerDown={(x) => { pad.current!.setPointerCapture(x.pointerId); last.current = at(x) }} onPointerMove={move} onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }} className="h-44 w-full touch-none rounded-2xl border-2 border-dashed bg-white" />{bad && <p role="alert" className="mt-1 text-brick">{bad}</p>}</div>
    <Button type="submit" size="lg" icon={Signature} className="h-14 text-lg">{t('op.agree')}</Button>
  </Step>
}

function PauseBox({ act, onClose }: { act: Do; onClose: () => void }) {
  const { t } = useTranslation(), [why, setWhy] = useState('stuck'), [min, setMin] = useState('30'), n = Number(min)
  return <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (n >= 1 && n <= 720) { act('pause', { reason: why, minutes: n }); onClose() } }}><div className="grid grid-cols-2 gap-2.5">{['stuck', 'rain', 'breakdown', 'farmer'].map((r) => <button type="button" key={r} aria-pressed={why === r} onClick={() => setWhy(r)} className={cn('rounded-2xl border p-3 text-base font-semibold', why === r && 'border-brand bg-brand-soft')}>{t(`op.${r}`)}</button>)}</div><p className="text-mute">{t(why === 'farmer' ? 'op.paid' : 'op.free')}</p><Field label={t('op.minutes')}>{(a) => <Input {...a} className={BIG} inputMode="numeric" maxLength={3} value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} />}</Field><Button type="submit" size="lg" disabled={!(n >= 1 && n <= 720)}>{t('op.save')}</Button></form>
}
function DieselBox({ j, act, onClose }: { j: Job; act: Do; onClose: () => void }) {
  const { t } = useTranslation(), [l, setL] = useState(''), [r, setR] = useState(''), ok = Number(l) > 0 && Number(l) <= 400 && r !== '' && Number(r) <= 100000, two = (s: string) => Math.round(Number(s) * 100) / 100
  return <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (ok) { act('diesel', { resource_id: j.engine_id, litres: two(l), amount: two(r) }); onClose() } }}><Field label={t('op.litres')}>{(a) => <Input {...a} className={BIG} inputMode="decimal" value={l} onChange={(e) => setL(clean(e.target.value))} />}</Field><Field label={t('op.amount')}>{(a) => <Input {...a} className={BIG} inputMode="decimal" value={r} onChange={(e) => setR(clean(e.target.value))} />}</Field><Button type="submit" size="lg" disabled={!ok}>{t('op.save')}</Button></form>
}
function BrokenBox({ j, act, onClose }: { j: Job; act: Do; onClose: () => void }) {
  const { t } = useTranslation(), [id, setId] = useState(String(j.machines[0].id)), [note, setNote] = useState('')
  return <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act('breakdown', { resource_id: Number(id), note: note.trim() }); toast.success(t('op.reported')); onClose() }}><Field label={t('op.which')}>{(a) => <Select {...a} value={id} onChange={(e) => setId(e.target.value)}>{j.machines.map((m) => <option key={m.id} value={m.id}>{say(m.name)}</option>)}</Select>}</Field><Field label={t('op.what')}>{(a) => <Input {...a} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}</Field><Button type="submit" look="danger" size="lg" disabled={note.trim().length < 3}>{t('op.report')}</Button></form>
}
