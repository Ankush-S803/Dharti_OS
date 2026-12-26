import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Download, Globe, MapPinned, PlugZap, Share, Signature, SquarePlus, WifiOff } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '@/lib/api'
import { Button, Card, Load, PageHead, ThemeSwitch } from '@/ui/kit'
import { Lang } from '@/ui/Lang'
import { Logo } from '@/ui/Mascot'
import { tr } from '@/lib/tr'

type Info = { apk: boolean; size_mb: number | null; address: string | null }
const LOCAL = /^(localhost|127\.|\[::1\])/

/** For visitors, and for the phone that scans the QR code. */
export default function GetApp() {
  const { t, i18n } = useTranslation()
  return (
    <div lang={i18n.language}>
      <header className="field-night px-4 pb-14 pt-4"><div className="mx-auto max-w-3xl"><div className="flex items-center justify-between gap-3"><Link to="/" aria-label={tr('Dharti OS')}><Logo light /></Link><div className="flex items-center gap-2 text-ink"><Lang /><span className="hidden sm:block"><ThemeSwitch onDark /></span></div></div>
        <h1 className="mt-5 text-[30px]">{t('app.get')}</h1><p className="opacity-90">{t('app.getNote')}</p></div></header>
      <main className="-mt-9 px-4 pb-10"><div className="mx-auto max-w-3xl"><Body /><Link to="/" className="mt-5 inline-flex w-fit items-center gap-1.5 font-medium text-mute hover:text-ink"><ArrowLeft className="size-4" />{t('app.home')}</Link></div></main>
    </div>
  )
}
/** The same steps inside a signed-in person's own pages, so their menu stays where it is. */
export function Inside() {
  const { t } = useTranslation()
  return <div className="mx-auto max-w-4xl"><PageHead title={t('app.get')} note={t('app.getNote')} /><Body /></div>
}

function Body() {
  const { t } = useTranslation(), q = useQuery({ queryKey: ['app'], queryFn: () => api<Info>('/public/app') }), phone = /android/i.test(navigator.userAgent), apple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  return (
    <div className="grid gap-4">{!apple && <Load q={q} rows={1}>{(d) => <Steps d={d} phone={phone} />}</Load>}
      {!phone && <Apple open={apple} />}
      <ul className="grid gap-3 sm:grid-cols-3">{([[WifiOff, 'app.offline'], [Signature, 'app.sign'], [MapPinned, 'app.walk']] as const).map(([Icon, k]) => <li key={k} className="flex gap-2.5"><Icon className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />{t(k)}</li>)}</ul>
    </div>
  )
}

/** iPhones need no app file: Safari puts the site on the home screen, where it opens full screen like an app. */
function Apple({ open }: { open: boolean }) {
  const { t } = useTranslation()
  return (
    <Card className="px-5 py-4"><details open={open}><summary className="cursor-pointer font-head text-lg font-semibold">{t('app.iphone')}</summary>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">{([['app.i1', Globe], ['app.i2', Share], ['app.i3', SquarePlus]] as const).map(([k, Icon]) => <li key={k} className="flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Icon className="size-5" aria-hidden="true" /></span>{t(k)}</li>)}</ol>
    </details></Card>
  )
}

function Steps({ d, phone }: { d: Info; phone: boolean }) {
  const { t } = useTranslation(), qr = useRef<HTMLCanvasElement>(null), address = LOCAL.test(location.host) ? d.address : location.origin
  useEffect(() => { if (qr.current && address) QRCode.toCanvas(qr.current, `${address}/phone`, { width: 170, margin: 1, color: { dark: '#12291d', light: '#ffffff' } }) }, [address, phone])
  return (
    <Card className="grid items-center gap-5 p-5 sm:grid-cols-[auto_1fr]">
      {!phone && (address ? <div className="text-center"><canvas ref={qr} className="mx-auto rounded-2xl border" aria-label={t('app.qr')} /><p className="num mt-1.5 font-semibold">{address.replace(/^https?:\/\//, '')}</p></div>
        : <p className="max-w-60 rounded-2xl bg-haldi-soft p-4 text-haldi-ink">{t('app.share')} <code className="mt-2 block rounded-lg bg-card px-2 py-1 text-ink">{tr('.\\start.ps1 -Share')}</code></p>)}
      <ol className="grid gap-3">{[phone ? null : t('app.s0'), t('app.s1'), t('app.s2')].filter(Boolean).map((s, i) => <li key={i} className="flex gap-3"><span className="num grid size-7 shrink-0 place-items-center rounded-full bg-haldi-soft font-bold text-haldi-ink">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}
        <li className="flex flex-wrap gap-2.5">
          {d.apk ? <a href="/api/public/app/Dharti.apk" download><Button size="lg" icon={Download}>{t('app.download')} <span className="num font-normal opacity-80">{tr('{0} MB', d.size_mb)}</span></Button></a> : <p className="text-mute">{t('app.none')}</p>}
          {phone && <a href={`dharti://connect?server=${encodeURIComponent(location.origin)}`}><Button size="lg" look="soft" icon={PlugZap}>{t('app.open')}</Button></a>}
        </li>
      </ol>
    </Card>
  )
}
