// Paying a bill online: the card on the farmer's bill, and the practice page used until real Razorpay keys are added.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { BadgeCheck, FlaskConical, IndianRupee, Loader2, QrCode, ShieldCheck, XCircle } from 'lucide-react'
import { motion } from 'motion/react'
import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, money, queryClient, showError } from '@/lib/api'
import { native } from '@/lib/native'
import { Button, Card, Field, Input, Load } from '@/ui/kit'
import { Lang } from '@/ui/Lang'
import { Logo } from '@/ui/Mascot'

type Online = { id: string; amount: number; status: 'waiting' | 'paid' | 'failed'; provider: 'razorpay' | 'practice'; url: string; reference: string | null; bill: string; token: string; farmer: string }
export type Payable = { token: string; left: number; upi_link: string | null; online: 'razorpay' | 'practice' | null }
const key = (token: string) => `paying-${token}`

export function PayCard({ b }: { b: Payable }) {
  const { t, i18n } = useTranslation(), go = useNavigate(), qr = useRef<HTMLCanvasElement>(null), [part, setPart] = useState(false), [amount, setAmount] = useState(''), [open, setOpen] = useState(() => sessionStorage.getItem(key(b.token)))
  const n = part ? Number(amount) : b.left, bad = part && amount !== '' && !(n >= 1 && n <= b.left && !/\.\d{3}/.test(amount)) ? t('pay.range', { left: money(b.left) }) : undefined
  // The gateway tells our server, and our server tells this page. Nothing the browser says can mark a bill as paid.
  const watch = useQuery({ queryKey: ['online', open], queryFn: () => api<Online>(`/public/online/${open}`), enabled: !!open, refetchInterval: (q) => q.state.data?.status === 'waiting' ? 3000 : false }), s = watch.data?.status
  useEffect(() => { if (s && s !== 'waiting') { sessionStorage.removeItem(key(b.token)); queryClient.invalidateQueries({ queryKey: ['bills'] }) } }, [s])
  useEffect(() => { if (b.upi_link && qr.current) QRCode.toCanvas(qr.current, b.upi_link, { width: 150, margin: 1, color: { dark: '#12291d', light: '#ffffff' } }) }, [b.upi_link])
  const start = useMutation({
    mutationFn: () => api<{ id: string; url: string; provider: string }>(`/public/bill/${b.token}/online`, part ? { amount: n } : {}),
    onSuccess: (r) => {
      sessionStorage.setItem(key(b.token), r.id)
      if (r.provider === 'practice') { go({ to: '/pay/$id', params: { id: r.id } }); return }
      setOpen(r.id)
      if (native) window.open(r.url, '_blank'); else location.href = r.url
    },
    onError: showError,
  })
  if (b.left <= 0) return <Card lang={i18n.language} className="flex items-center gap-4 border-brand/40 bg-brand-soft p-5 text-brand"><BadgeCheck className="size-9 shrink-0" aria-hidden="true" /><div><h2 className="text-xl">{t('pay.done')}</h2><p>{t('pay.thanks')}</p></div></Card>
  if (!b.online && !b.upi_link) return null
  return (
    <Card lang={i18n.language} className="no-print grid gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl">{t('pay.title')}</h2><Lang /></div>
      {open && s === 'waiting' && <p role="status" className="flex items-center gap-2.5 rounded-xl bg-haldi-soft px-4 py-3 text-haldi-ink"><Loader2 className="size-5 shrink-0 animate-spin" />{t('pay.waiting')}</p>}
      {s === 'failed' && <p role="alert" className="flex items-center gap-2.5 rounded-xl bg-brick-soft px-4 py-3 text-brick"><XCircle className="size-5 shrink-0" />{t('pay.failed')}</p>}
      {b.online && <>
        {part && <Field label={t('pay.amount')} error={bad}>{(a) => <Input {...a} autoFocus icon={IndianRupee} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} className="num h-12 text-xl font-bold" />}</Field>}
        <Button size="lg" className="h-14 w-full text-lg" busy={start.isPending} disabled={!!bad || !(n > 0)} onClick={() => start.mutate()}>{n > 0 ? t('pay.now', { amount: money(n) }) : t('pay.title')}</Button>
        <button className="w-fit font-semibold text-brand hover:underline" onClick={() => setPart(!part)}>{t(part ? 'pay.full' : 'pay.part')}</button>
      </>}
      {b.upi_link && <div className="flex flex-wrap items-center gap-4 border-t pt-4"><canvas ref={qr} className="rounded-xl border" aria-label={t('pay.upiQr')} /><div className="max-w-60"><p className="flex items-center gap-2 font-semibold"><QrCode className="size-5" aria-hidden="true" />{t('pay.upi')}</p><p className="text-mute">{t('pay.upiNote')}</p><a href={b.upi_link} className="mt-1 inline-block font-semibold text-brand hover:underline sm:hidden">{t('pay.upiOpen')}</a></div></div>}
    </Card>
  )
}

export default function Practice() {
  const { t, i18n } = useTranslation(), { id } = useParams({ strict: false }) as { id: string }, q = useQuery({ queryKey: ['online', id], queryFn: () => api<Online>(`/public/online/${id}`) })
  const end = useMutation({ mutationFn: (result: 'paid' | 'failed') => api<Online>(`/public/online/${id}/practice`, { result }), onSuccess: (r) => { queryClient.setQueryData(['online', id], r); queryClient.invalidateQueries({ queryKey: ['bills'] }); queryClient.invalidateQueries({ queryKey: ['my'] }) }, onError: showError })
  return (
    <main lang={i18n.language} className="field-night grid min-h-(--screen) place-items-center px-4 py-8"><div className="w-full max-w-md">
      <div className="mb-5 flex items-center justify-between"><Logo light /><div className="text-ink"><Lang /></div></div>
      <Card className="overflow-hidden text-ink"><Load q={q}>{(o) => <>
        <p className="flex items-center gap-2.5 bg-haldi-soft px-5 py-3 font-semibold text-haldi-ink"><FlaskConical className="size-5 shrink-0" aria-hidden="true" />{t('pay.practice')}</p>
        <div className="grid gap-4 p-6 text-center">
          {o.status === 'waiting' ? <>
            <div><h1 className="text-xl">{t('pay.bill', { n: o.bill })}</h1><p className="text-mute">{o.farmer}</p></div><p className="num font-head text-[46px] font-bold leading-none">{money(o.amount)}</p>
            <Button size="lg" className="h-14 text-lg" icon={ShieldCheck} busy={end.isPending} onClick={() => end.mutate('paid')}>{t('pay.try')}</Button><Button look="plain" disabled={end.isPending} onClick={() => end.mutate('failed')}>{t('pay.tryFail')}</Button>
          </> : <>
            <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }} className={`mx-auto grid size-20 place-items-center rounded-full ${o.status === 'paid' ? 'bg-brand-soft text-brand' : 'bg-brick-soft text-brick'}`}>{o.status === 'paid' ? <BadgeCheck className="size-11" /> : <XCircle className="size-11" />}</motion.span>
            <div role="status"><h1 className="text-2xl">{o.status === 'paid' ? t('pay.got', { amount: money(o.amount) }) : t('pay.failedShort')}</h1><p className="text-mute">{o.status === 'paid' ? t('pay.written') : t('pay.failed')}</p>{o.status === 'paid' && <p className="num mt-1 text-sm text-mute">{o.reference}</p>}</div>
            <Link to="/bill/$token" params={{ token: o.token }}><Button size="lg" className="w-full">{t('pay.back')}</Button></Link>
          </>}
        </div></>}</Load></Card>
    </div></main>
  )
}
