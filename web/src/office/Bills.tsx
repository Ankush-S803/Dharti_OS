import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowLeft, BellRing, Download, ExternalLink, HandCoins, Printer, ReceiptIndianRupee } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { api, clock, day, money, newId, num } from '@/lib/api'
import { native, server } from '@/lib/native'
import { useMe } from '@/lib/session'
import { usePost, useSave, useSlow } from '@/lib/use'
import { Button, Card, Empty, Field, Input, Load, Modal, PageHead, Pager, Pills, SearchBox, Status, Table } from '@/ui/kit'
import { Logo } from '@/ui/Mascot'
import { Picture } from '@/ui/Picture'
import { say, tr } from '@/lib/tr'

const units = (l: { qty: number; unit: string }) => say(l.qty === 1 ? l.unit : `${l.unit}s`)
export type Bill = {
  id: number; number: string; farmer: string; farmer_id: number; village: string; phone: string; token: string; issued_on: string; due_on: string; total: number; paid: number; left: number; state: string; last_reminded_on: string | null
  lines: { description: string; qty: number; unit: string; rate: number; amount: number }[]; payments: { amount: number; method: string; at: string; reference: string | null }[]; photo?: string | null; signature?: string | null
  job: null | { ticket_no: number; service: string; service_hi: string; machine: string; operator: string; started_at: string; ended_at: string; meter_start: number; meter_end: number; area_acres: number; confirmed_name: string; confirmed_at: string; pauses: { reason: string; minutes: number; billable: boolean }[] }
}
type Show = 'all' | 'due' | 'overdue' | 'paid'

export function Bills() {
  const [show, setShow] = useState<Show>(() => new URLSearchParams(location.search).get('show')?.replaceAll('"', '') as Show || 'all'), [text, setText] = useState(''), [page, setPage] = useState(1), slow = useSlow(text), go = useNavigate(), me = useMe()
  const q = useQuery({ queryKey: ['bills', show, slow, page], queryFn: () => api<{ counts: Record<Show, number>; total: number; sum_left: number; rows: Bill[] }>(`/bills?show=${show}&page=${page}&q=${encodeURIComponent(slow)}`), placeholderData: (old) => old }), c = q.data?.counts
  return (
    <>
      <PageHead title={tr('Bills')} note={q.data && <>{tr('{0} left to collect. Bills are made from the field record, never typed.', money(q.data.sum_left))}</>}>{!native && me?.role === 'owner' && <a href="/api/reports/bills.csv"><Button look="soft" icon={Download}>{tr('CSV')}</Button></a>}</PageHead>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Pills label={tr('Show')} value={show} onChange={(v) => { setShow(v); setPage(1) }} options={[['all', tr('All {0}', c?.all ?? '')], ['due', tr('Not paid {0}', c?.due ?? '')], ['overdue', tr('Overdue {0}', c?.overdue ?? '')], ['paid', tr('Paid {0}', c?.paid ?? '')]]} /><SearchBox label={tr('Farmer, mobile or bill number')} value={text} onChange={(v) => { setText(v); setPage(1) }} /></div>
      <Table busy={q.isPending} head={[tr('Bill'), tr('Farmer'), tr('Date'), tr('Due'), tr('Total'), tr('Left'), tr('Status')]} empty={<Empty icon={ReceiptIndianRupee} title={tr('No bills match')} />}>
        {(q.data?.rows ?? []).map((b) => <tr key={b.id} className="num cursor-pointer" onClick={() => go({ to: '/app/bills/$id', params: { id: String(b.id) } })}><td><Link to="/app/bills/$id" params={{ id: String(b.id) }} className="font-semibold hover:underline">{b.number}</Link></td><td>{b.farmer}<p className="text-sm text-mute">{say(b.village)}</p></td><td>{day(b.issued_on)}</td><td>{day(b.due_on)}</td><td>{money(b.total)}</td><td className="font-semibold">{b.left ? money(b.left) : ''}</td><td><Status is={b.state} /></td></tr>)}
      </Table>
      <Pager page={page} total={q.data?.total ?? 0} onPage={setPage} />
    </>
  )
}

const HOW: Record<string, string> = { cash: 'Cash', upi: 'UPI', online: 'Paid online' }
export const Payments = ({ b }: { b: Bill }) => <Card className="p-5"><h2 className="text-lg">{tr('Payments')}</h2>{b.payments.length ? <ul className="mt-1 divide-y">{b.payments.map((p, i) => <li key={i} className="flex justify-between gap-3 py-2"><span className="min-w-0">{HOW[p.method]}<span className="block break-words text-sm text-mute">{day(p.at)}, {clock(p.at)}{p.reference && `, ${p.reference}`}</span></span><strong className="num">{money(p.amount)}</strong></li>)}</ul> : <p className="text-mute">{tr('Nothing received yet.')}</p>}</Card>
const WHY: Record<string, string> = { stuck: 'Stuck in mud', rain: 'Rain', breakdown: 'Breakdown', farmer: 'Farmer asked to wait' }
/** The bill itself, shared by the office page and the farmer's link. */
export function BillPaper({ b }: { b: Bill }) {
  const qr = useRef<HTMLCanvasElement>(null)
  useEffect(() => { QRCode.toCanvas(qr.current!, `${server()}/bill/${b.token}`, { width: 104, margin: 1, color: { dark: '#12291d', light: '#ffffff' } }) }, [b.token])
  return (
    <Card className="p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><Logo /><p className="mt-2 text-mute">{tr('Dharti Agri Rentals, Indore')}</p></div><div className="text-right"><p className="num font-head text-xl font-bold">{b.number}</p><p className="text-mute">{day(b.issued_on, true)}</p><Status is={b.state} /></div></div>
      <div className="mt-6 flex flex-wrap justify-between gap-4 border-y py-4"><div><p className="text-sm text-mute">{tr('Bill to')}</p><p className="text-lg font-semibold">{b.farmer}</p><p className="num text-mute">{say(b.village)}, {b.phone}</p></div><div className="sm:text-right"><p className="text-sm text-mute">{tr('Pay by')}</p><p className="text-lg font-semibold">{day(b.due_on, true)}</p></div></div>
      <div tabIndex={0} className="overflow-x-auto"><table className="num mt-4 w-full text-left"><thead className="text-sm text-mute"><tr><th className="pb-2 font-semibold">{tr('Work')}</th><th className="hidden pb-2 font-semibold sm:table-cell">{tr('Quantity')}</th><th className="hidden pb-2 font-semibold sm:table-cell">{tr('Rate')}</th><th className="pb-2 text-right font-semibold">{tr('Amount')}</th></tr></thead><tbody className="divide-y">{b.lines.map((l, i) => <tr key={i}><td className="py-2.5 pr-4">{say(l.description)}{l.unit !== 'group' && <span className="block text-sm text-mute sm:hidden">{num(l.qty)} {units(l)} × {money(l.rate)}</span>}</td><td className="hidden sm:table-cell">{l.unit === 'group' ? '' : `${num(l.qty)} ${units(l)}`}</td><td className="hidden sm:table-cell">{l.unit === 'group' ? '' : money(l.rate)}</td><td className="text-right font-medium">{money(l.amount)}</td></tr>)}</tbody></table></div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t pt-4"><div className="flex items-center gap-3"><canvas ref={qr} className="rounded-lg border" aria-label={tr('QR code that opens this bill')} /><p className="max-w-40 text-sm text-mute">{tr('Scan to open this bill on any phone.')}</p></div><dl className="num grid w-full grid-cols-[1fr_auto] gap-x-8 gap-y-1 sm:w-auto sm:grid-cols-[auto_auto] [&>dd]:text-right"><dt className="text-mute">{tr('Total')}</dt><dd className="font-semibold">{money(b.total)}</dd><dt className="text-mute">{tr('Paid')}</dt><dd className="font-semibold">{money(b.paid)}</dd><dt className="font-head text-xl font-bold">{tr('Left to pay')}</dt><dd className="font-head text-xl font-bold">{money(b.left)}</dd></dl></div>
      <p className="mt-4 text-sm text-mute">{tr('No GST: machine hire for farm work is exempt (SAC 9986).')}</p>
    </Card>
  )
}
export function JobProof({ b }: { b: Bill }) {
  const j = b.job
  if (!j) return null
  return <Card className="p-5"><h2 className="text-lg">{tr('Why this amount')}</h2><dl className="mt-2 grid grid-cols-[110px_1fr] gap-y-1.5">{[[tr('Machine'), say(j.machine)], [tr('Operator'), j.operator], [tr('Time'), tr('{0}, {1} to {2}', day(j.started_at), clock(j.started_at), clock(j.ended_at))], [tr('Meter'), tr('{0} to {1} hours', num(j.meter_start, 1), num(j.meter_end, 1))], [tr('Area'), tr('{0} acres', num(j.area_acres))], [tr('Confirmed by'), `${j.confirmed_name}, ${clock(j.confirmed_at)}`]].map(([k, v]) => <div key={k} className="contents"><dt className="text-mute">{k}</dt><dd className="num font-medium">{v}</dd></div>)}</dl>
    {j.pauses.map((p, i) => <p key={i} className="mt-2 rounded-lg bg-haldi-soft px-3 py-2 text-haldi-ink">{tr('{0}, {1} min. {2}', say(WHY[p.reason]), p.minutes, p.billable ? tr('Billed.') : tr('Not billed to the farmer.'))}</p>)}
    {(b.photo || b.signature) && <div className="mt-3 grid grid-cols-2 gap-3">{b.photo && <figure><Picture name={b.photo} alt={tr('Finished field')} className="h-32 w-full rounded-xl border object-cover" /><figcaption className="text-sm text-mute">{tr('Field photo')}</figcaption></figure>}{b.signature && <figure><Picture name={b.signature} alt={tr('Signature of {0}', j.confirmed_name)} className="h-32 w-full rounded-xl border bg-white object-contain" /><figcaption className="text-sm text-mute">{tr('Farmer\'s signature')}</figcaption></figure>}</div>}
  </Card>
}

export function BillPage() {
  const { id } = useParams({ strict: false }) as { id: string }, q = useQuery({ queryKey: ['bills', 'one', id], queryFn: () => api<Bill>(`/bills/${id}`) }), [pay, setPay] = useState(false)
  const remind = useSave(() => api(`/bills/${id}/remind`, {}), tr('Reminder sent in Hindi'))
  return <Load q={q}>{(b) => <>
    <div className="no-print"><PageHead back={<Link to="/app/bills" className="mb-1 inline-flex items-center gap-1 text-mute hover:text-ink"><ArrowLeft className="size-4" />{tr('Bills')}</Link>} title={tr('Bill for {0}', b.farmer)}><a href={`${server()}/bill/${b.token}`} target="_blank" rel="noreferrer"><Button look="soft" icon={ExternalLink}>{tr('Farmer\'s view')}</Button></a>{!native && <Button look="soft" icon={Printer} onClick={() => print()}>{tr('Print')}</Button>}{b.left > 0 && <><Button look="soft" icon={BellRing} busy={remind.isPending} onClick={() => remind.mutate(undefined)}>{tr('Remind')}</Button><Button icon={HandCoins} onClick={() => setPay(true)}>{tr('Receive payment')}</Button></>}</PageHead></div>
    <div className="grid items-start gap-5 xl:grid-cols-[1.6fr_1fr]"><BillPaper b={b} /><div className="no-print grid gap-5"><JobProof b={b} /><Payments b={b} /></div></div>
    {pay && <PayForm b={b} onClose={() => setPay(false)} />}
  </>}</Load>
}

function PayForm({ b, onClose }: { b: Bill; onClose: () => void }) {
  const [method, setMethod] = useState<'cash' | 'upi'>('cash'), [amount, setAmount] = useState(String(b.left)), [reference, setReference] = useState(''), [client_id] = useState(newId), n = Number(amount)
  const save = usePost(`/bills/${b.id}/pay`, (r: any) => tr('{0} received and written in the khata', money(r.amount)), onClose), bad = !(n > 0) ? tr('Enter the amount') : n > b.left ? tr('Only {0} is left', money(b.left)) : /\.\d{3}/.test(amount) ? tr('Two decimals at most') : undefined
  return <Modal open onClose={onClose} title={tr('Receive payment')} note={tr('{0} owes {1} on this bill. Part payment is fine.', b.farmer, money(b.left))}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!bad) save.mutate({ amount: n, method, reference: reference || null, client_id }) }}><Pills label={tr('Method')} value={method} onChange={setMethod} options={[['cash', tr('Cash')], ['upi', 'UPI']]} /><Field label={tr('Amount received (₹)')} error={bad}>{(a) => <Input {...a} autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} className="num text-xl font-bold" />}</Field>{method === 'upi' && <Field label={tr('UPI reference number')} hint={tr('Check it in your bank app first. Dharti only records the payment.')}>{(a) => <Input {...a} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />}</Field>}<Button type="submit" size="lg" busy={save.isPending} disabled={!!bad}>{tr('Save payment')}</Button></form></Modal>
}
