import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarClock, Check, CloudRain, IndianRupee, Menu, Phone, ShieldX, Smartphone, Tractor, X } from 'lucide-react'
import { AnimatePresence, motion, useAnimationControls } from 'motion/react'
import { useMemo, useState } from 'react'
import { api, day, money, num } from '@/lib/api'
import { bookLink, home, phoneLink, useMe } from '@/lib/session'
import { Button, cn, ThemeSwitch } from '@/ui/kit'
import { MapView } from '@/ui/MapView'
import { LangButton } from '@/ui/Lang'
import { Logo } from '@/ui/Mascot'
import { Scene } from './Scene'
import { isHindi, say, tr } from '@/lib/tr'

export type Start = {
  demo: boolean; farmers: number; machines: number; kinds: Record<string, number>; villages: { id: number; name: string; name_hi: string; lat: number; lng: number }[]
  services: { code: string; name: string; name_hi: string; unit: string; rate: number }[]; rain: { years: number; usual_day: string; early_day: string; late_day: string }; crossed_2026: string
}
export const useStart = () => useQuery({ queryKey: ['start'], queryFn: () => api<Start>('/public/start'), staleTime: 300_000 })

const pop = (delay: number) => ({ initial: { opacity: 0, y: 22, rotate: 0 }, animate: { opacity: 1, y: 0 }, transition: { delay, type: 'spring' as const, stiffness: 180, damping: 20 } })

/** What happens on a sowing day, on both sides of the headline: a call comes, the rain comes, the ticket is fixed. */
function HeroCards() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto hidden h-72 max-w-7xl xl:block" aria-hidden="true">
      <motion.div {...pop(0.5)} className="glass absolute left-5 top-4 flex w-60 items-center gap-3 rounded-xl p-3">
        <span className="grid size-9 place-items-center rounded-full bg-[#e0a100] text-[#1b1400]"><Phone className="size-[18px]" /></span>
        <div><p className="text-sm opacity-80">{tr('Missed call, 9:42 am')}</p><p className="font-semibold">{tr('Ramesh Patel, Hatod')}</p></div>
      </motion.div>
      <motion.div {...pop(1.5)} className="glass absolute right-5 top-4 w-60 rounded-xl p-3.5">
        <div className="flex items-baseline justify-between"><span className="text-sm opacity-80">{tr('Rain since 1 June')}</span><span className="font-head text-lg font-bold">{tr('115.9 mm')}</span></div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20"><motion.div className="h-full rounded-full bg-[#8fc5ff]" initial={{ width: '6%' }} animate={{ width: '100%' }} transition={{ delay: 1.6, duration: 1.8, ease: 'easeOut' }} /></div>
        <p className="mt-1.5 text-sm opacity-85">{tr('Crossed 100 mm on 29 June 2026. Sowing can start.')}</p>
      </motion.div>
      <motion.div {...pop(3)} className="absolute left-5 top-28 w-60 rounded-xl bg-white p-3.5 text-[#18221b] shadow-xl">
        <div className="flex items-center justify-between"><span className="font-head text-lg font-bold">{tr('Token 14')}</span><span className="inline-flex items-center gap-1 rounded-full bg-[#e2efe5] px-2 py-0.5 text-[13px] font-semibold text-[#1f5c3a]"><Check className="size-3.5" />{tr('Time fixed')}</span></div>
        <p className="mt-1 text-sm" lang="hi">सीड ड्रिल, 30 जून, सुबह 8 बजे। खेत: 3.3 एकड़।</p>
      </motion.div>
    </div>
  )
}

/** A practice board: try to give one tractor to two farmers. */
function TryDouble() {
  const [job, setJob] = useState<{ from: number; to: number; ok: boolean } | null>(null), shake = useAnimationControls()
  const TAKEN = { from: 8, to: 11 }, left = (h: number) => `${((h - 6) / 12) * 100}%`
  const attempt = (from: number) => {
    const to = from + 2.5, ok = from >= TAKEN.to || to <= TAKEN.from
    setJob({ from, to, ok })
    if (!ok) shake.start({ x: [0, -9, 8, -6, 4, 0], transition: { duration: 0.4 } })
  }
  const h = (n: number) => `${Math.floor(n) > 12 ? Math.floor(n) - 12 : Math.floor(n)}:${n % 1 ? '30' : '00'} ${n >= 12 ? 'pm' : 'am'}`
  return (
    <div className="rounded-3xl border bg-card p-5 shadow-lift sm:p-7">
      <div className="mb-3 flex items-center gap-2 font-semibold"><Tractor className="size-5 text-brand" />{tr('Tractor T1, Tuesday')}</div>
      <motion.div animate={shake} className="relative h-24 rounded-xl bg-sunk">
        {[6, 9, 12, 15, 18].map((x) => <span key={x} className="absolute top-1 text-xs text-mute" style={x === 18 ? { right: 6 } : { left: `calc(${left(x)} + 6px)` }}>{h(x).replace(':00', '')}</span>)}
        <div className="absolute bottom-3 top-7 rounded-lg bg-brand px-3 py-2 font-semibold text-brand-ink" style={{ left: left(TAKEN.from), width: `${(3 / 12) * 100}%` }}>{tr('Ramesh')}</div>
        <AnimatePresence>
          {job && <motion.div key={`${job.from}`} initial={{ y: -34, opacity: 0 }} animate={job.ok ? { y: 0, opacity: 1 } : { y: [-34, -6, -20], opacity: [0, 1, 0.9] }} exit={{ opacity: 0 }} className={cn('absolute bottom-3 top-7 rounded-lg px-3 py-2 font-semibold', job.ok ? 'bg-haldi text-[#1b1400]' : 'border-2 border-dashed border-brick bg-brick-soft text-brick')} style={{ left: left(job.from), width: `${(2.5 / 12) * 100}%` }}>{tr('Suresh')}</motion.div>}
        </AnimatePresence>
      </motion.div>
      <div className="mt-4 flex flex-wrap gap-2"><Button onClick={() => attempt(9.5)}>{tr('Give it to Suresh at 9:30')}</Button><Button look="soft" onClick={() => attempt(12)}>{tr('Give it to Suresh at 12:00')}</Button></div>
      <p role="status" className={cn('mt-3 flex min-h-12 items-start gap-2', job && !job.ok ? 'text-brick' : 'text-mute')}>
        {!job ? tr('This is a practice board. Nothing here is saved.') : job.ok ? <><Check className="mt-0.5 size-5 shrink-0 text-brand" />{tr('Booked. T1 is free from {0}, so Suresh gets {1}.', h(TAKEN.to), h(job.from))}</> : <><ShieldX className="mt-0.5 size-5 shrink-0" />{tr('Refused. T1 is with Ramesh until {0}. In the real app the database itself says no, even if two people press the button together.', h(TAKEN.to))}</>}
      </p>
    </div>
  )
}

const YEAR = [
  { when: 'Early June', icon: Phone, title: 'The phone does not stop', before: 'Names in a diary. Missed calls forgotten.', now: 'Every call, missed call and WhatsApp message waits in one inbox until someone books it.' },
  { when: 'End of June', icon: CloudRain, title: '100 mm of rain, five days to sow', before: 'One seed drill promised to two villages.', now: 'A fair queue in ticket order, and a day plan that counts driving time.' },
  { when: 'July', icon: Smartphone, title: 'Black soil, no signal', before: 'Hours on a paper slip, then an argument.', now: 'The operator records meter, area and photo offline. The farmer signs on the phone.' },
  { when: 'After every job', icon: IndianRupee, title: 'The bill writes itself', before: 'Dues in a khata only one person can read.', now: 'The bill comes from the field record. Reminders go out until it is paid.' },
]
export default function Landing() {
  const { data } = useStart(), me = useMe(), [menu, setMenu] = useState(false)
  const pins = useMemo(() => [{ id: 'base', lat: 22.662, lng: 75.801, size: 26, color: '#1f5c3a', text: 'D', label: tr('Dharti yard') }, ...(data?.villages ?? []).map((v) => ({ id: v.id, lat: v.lat, lng: v.lng, size: 13, color: '#e0a100', label: say(v.name), popup: `<strong>${v.name}</strong> ${v.name_hi}` }))], [data])
  return (
    <div>
      <section className="night-sky relative overflow-hidden">
        <Scene />
        <nav aria-label={tr('Main')} className="relative z-20 mx-auto flex max-w-7xl items-center justify-between gap-3 whitespace-nowrap px-5 py-4">
          <Logo light />
          <div className="flex items-center gap-2">
            <LangButton className="glass" /><span className="hidden md:block"><ThemeSwitch onDark /></span>
            {me ? <Link to={home(me.role)}><Button look="white">{tr('Open my page')}</Button></Link> : <><Link to="/login" className="hidden sm:block"><Button look="glass">{tr('Sign in')}</Button></Link><Link to="/signup" className="max-[430px]:hidden"><Button look="white">{tr('Create account')}</Button></Link></>}
            <button className="glass grid size-10 place-items-center rounded-lg md:hidden" aria-label={tr('Menu')} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X className="size-5" /> : <Menu className="size-5" />}</button>
          </div>
        </nav>
        {menu && <div className="glass relative z-20 mx-5 grid gap-1 rounded-xl p-3 md:hidden">{me ? <Link to={home(me.role)} className="rounded-lg px-3 py-2">{tr('Open my page')}</Link> : <><Link to="/login" className="rounded-lg px-3 py-2">{tr('Sign in')}</Link><Link to="/signup" className="rounded-lg px-3 py-2">{tr('Create account')}</Link></>}<div className="flex px-3 py-2"><ThemeSwitch onDark /></div></div>}
        <div className="relative z-10">
          <HeroCards />
          <div className="mx-auto max-w-2xl px-5 pb-[max(300px,20.8vw)] pt-5 text-center sm:pt-6">
            <p className="font-head text-lg font-semibold text-[#f1cb6b]" lang="hi">पहली कॉल से आखिरी भुगतान तक</p>
            <h1 className="mt-1 text-balance text-[34px] leading-[1.1] sm:text-[46px]">{tr('The right machine, in the right field, before the soil dries.')}</h1>
            <p className="mx-auto mt-3 max-w-xl text-pretty text-[17px] opacity-90">{tr('Dharti OS replaces the diary and the khata for farm machine rental. Farmers get a fair turn, operators keep a clear record, and the owner knows what every machine earns.')}</p>
          </div>
        </div>
        {/* On the soil, below the row that the tractor sows: the scene grows with the screen, so this does too */}
        <div className="absolute inset-x-0 bottom-[max(42px,2.9vw)] z-10 flex justify-center gap-2.5 px-4 sm:gap-3"><Link {...bookLink(me)}><Button look="white" size="lg" className="max-sm:px-4 max-sm:text-[15px]">{tr('Book a machine')}</Button></Link><Link to="/queue"><Button look="glass" size="lg" icon={CalendarClock} className="max-sm:px-4 max-sm:text-[15px] max-sm:[&>svg]:hidden">{tr('See today\'s queue')}</Button></Link></div>
      </section>

      <section id="proof" className="mx-auto grid max-w-7xl scroll-mt-6 items-center gap-8 px-5 py-10 lg:grid-cols-2">
        <div>
          <h2 className="text-[28px]">{tr('Try to promise one tractor twice')}</h2>
          <p className="mt-3 max-w-lg text-lg text-mute">{tr('In sowing week, a double promise costs a farmer the season. So the rule does not live in someone\'s memory, or even in our code. It lives in the database.')}</p>
          <ul className="mt-5 grid gap-2.5">{[tr('A seed drill job holds the drill, a tractor and an operator together'), tr('Driving time between villages is blocked too'), tr('If one part is busy, nothing is half-booked')].map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 size-5 shrink-0 text-brand" />{t}</li>)}</ul>
        </div>
        <TryDouble />
      </section>

      <section id="year" className="scroll-mt-6 bg-sunk/70 py-10">
        <div className="mx-auto max-w-7xl px-5">
          <h2 className="text-[28px]">{tr('One farming year, start to finish')}</h2>
          <ol className="mt-7 grid gap-x-10 gap-y-7 border-l-2 border-haldi pl-7 lg:grid-cols-4 lg:gap-6 lg:border-l-0 lg:border-t-2 lg:pl-0">
            {YEAR.map(({ when, icon: Icon, title, before, now }) => (
              <li key={when} className="relative lg:pt-8">
                <span className="absolute -left-[41px] top-0 grid size-7 place-items-center rounded-full bg-haldi text-[#1b1400] lg:-top-3.5 lg:left-0"><Icon className="size-4" /></span>
                <p className="font-semibold text-haldi-ink">{say(when)}</p><h3 className="mt-0.5 text-xl">{say(title)}</h3>
                <p className="mt-2 text-mute line-through decoration-brick/50">{say(before)}</p><p className="mt-1.5">{say(now)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="villages" className="mx-auto max-w-7xl scroll-mt-6 px-5 py-10">
        <div className="mb-6 max-w-2xl"><h2 className="text-[28px]">{data ? tr('{0} villages around Indore', data.villages.length) : tr('Villages around Indore')}</h2><p className="mt-2 text-lg text-mute">{tr('{0}Farm machine hire has no GST, so the price below is the price you pay.', data && `${tr('{0} machines and {1} farmers.', data.machines, data.farmers.toLocaleString('en-IN'))} `)}</p></div>
        <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
          <MapView pins={pins} className="h-[380px] border" zoom={9.1} center={[75.82, 22.66]} scrollZoom={false} />
          <div className="flex flex-col divide-y rounded-2xl border bg-card px-5 shadow-lift">
            {data?.services.map((s) => <div key={s.code} className="flex flex-1 items-center justify-between gap-3 py-3.5"><div><p className="font-semibold">{isHindi() ? s.name_hi : s.name}</p>{!isHindi() && <p className="text-sm text-mute" lang="hi">{s.name_hi}</p>}</div><p className="text-right"><span className="font-head text-xl font-bold">{money(s.rate)}</span><span className="text-mute"> / {say(s.unit)}</span></p></div>)}
            <div className="flex flex-1 items-center justify-between gap-3 py-3.5"><div><p className="font-semibold">{tr('Sprayer or water pump')}</p><p className="text-sm text-mute">{tr('₹1,000 deposit, returned')}</p></div><p><span className="font-head text-xl font-bold">₹300</span><span className="text-mute">{tr('/ day')}</span></p></div>
          </div>
        </div>
        {data && <p className="mt-4 text-mute">{tr('Checked against {0} years of Indore rain: the 100 mm sowing mark usually comes around {1}. In 2026 it came on {2}.', num(data.rain.years), data.rain.usual_day, day(data.crossed_2026))}</p>}
      </section>

      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-mute"><Logo small /><nav aria-label={tr('More')} className="flex gap-5 font-medium"><Link to="/queue" className="hover:text-ink hover:underline">{tr('Today\'s queue')}</Link><Link {...phoneLink(me)} className="hover:text-ink hover:underline">{tr('Phone app')}</Link></nav><p>{tr('Rain data: Open-Meteo. Maps: OpenFreeMap, OpenMapTiles and OpenStreetMap contributors.')}</p></footer>
    </div>
  )
}
