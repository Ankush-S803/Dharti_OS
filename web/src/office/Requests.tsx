import { useQuery } from '@tanstack/react-query'
import { Globe, Inbox, MessageCircle, Mic, Phone, PhoneMissed, Plus, SearchX, Sparkles, UserRound } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { ago, api, day } from '@/lib/api'
import { native } from '@/lib/native'
import { useSave } from '@/lib/use'
import { Badge, Button, Card, Empty, Field, Input, Load, Modal, PageHead, Pills, Select, TextArea } from '@/ui/kit'
import { Recorder, VoiceNote } from '@/ui/Voice'
import { OfficePhone } from './OfficePhone'
import { BookingForm, useLookups, type Prefill } from './BookingForm'
import { Goodbye, WHY } from './Goodbye'
import { say, tr } from '@/lib/tr'

type Read = { service: string; sure: number; area_value: number | null; area_unit: string | null; crop: string | null; wanted_on: string | null }
type Row = { id: number; channel: string; phone: string; text: string | null; read: Read | null; status: string; at: string; ticket_no: number | null; voice: 'waiting' | 'heard' | 'silent' | 'no_model' | 'failed' | null; audio: boolean; close_reason: string | null; close_note: string | null; farmer: { id: number; name: string; village: string } | null }
const CHANNEL = { call: [Phone, 'Phone call'], missed_call: [PhoneMissed, 'Missed call'], whatsapp: [MessageCircle, 'WhatsApp'], voice: [Mic, 'Voice note'], walk_in: [UserRound, 'At the counter'], portal: [Globe, 'Farmer page'] } as const
const NOT_BOOKING: Record<string, string> = { small_tool: 'Small tool', other: 'Something else' }

const VOICE = { waiting: 'Listening to the voice note…', silent: 'No words were heard. Please play it.', no_model: 'Please play it to hear what they said.', failed: 'This voice note could not be opened. Please call back.' }

export default function Requests() {
  const [show, setShow] = useState<'new' | 'booked' | 'closed'>('new'), [adding, setAdding] = useState(false), [book, setBook] = useState<Prefill>(), [no, setNo] = useState<Row>(), look = useLookups().data
  const q = useQuery({ queryKey: ['requests', show], queryFn: () => api<{ counts: Record<string, number>; rows: Row[] }>(`/requests?status=${show}`), refetchInterval: (q) => q.state.data?.rows.some((r) => r.voice === 'waiting') ? 2000 : false })
  const close = useSave((id: number) => api(`/requests/${id}/close`, {}), tr('Marked as handled')), n = q.data?.counts
  return (
    <>
      <PageHead title={tr('Requests')} note={tr('Every call, missed call and message waits here until someone answers it.')}><Button icon={Plus} onClick={() => setAdding(true)}>{tr('Add a request')}</Button></PageHead>
      <div className="mb-4"><Pills label={tr('Show')} value={show} onChange={setShow} options={[['new', tr('New {0}', n?.new ?? '')], ['booked', tr('Booked {0}', n?.booked ?? '')], ['closed', tr('Handled {0}', n?.closed ?? '')]]} /></div>
      {native && <OfficePhone />}
      <Load q={q}>{(d) => d.rows.length ? (
        <ul className="grid gap-3"><AnimatePresence initial={false}>{d.rows.map((r) => {
          const [Icon, name] = CHANNEL[r.channel as keyof typeof CHANNEL] ?? CHANNEL.call, service = look?.services.find((s) => s.code === r.read?.service)
          return (
            <motion.li key={r.id} layout initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 60 }}><Card className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
              <span className={`grid size-10 place-items-center rounded-2xl ${r.channel === 'missed_call' ? 'bg-brick-soft text-brick' : 'bg-brand-soft text-brand'}`}><Icon className="size-5" /></span>
              <div className="min-w-52 flex-1"><p className="font-semibold">{r.farmer ? `${r.farmer.name}, ${say(r.farmer.village)}` : tr('New number')} <span className="num font-normal text-mute">{r.phone}</span></p><p className="text-sm text-mute">{say(name)}, {ago(r.at)}</p>
                {(r.audio || (r.voice && r.voice !== 'heard')) && <div className="mt-2 flex flex-wrap items-center gap-2.5">{r.audio && <VoiceNote src={`/api/requests/${r.id}/audio`} label={tr('Play the voice note')} />}{r.voice && r.voice !== 'heard' && <span className={`text-sm ${r.voice === 'waiting' ? 'animate-pulse text-mute' : 'text-mute'}`} role="status">{say(VOICE[r.voice])}</span>}</div>}
                {r.text && <p className="mt-1.5 text-[16px]" lang={/[\u0900-\u097f]/.test(r.text) ? 'hi' : undefined}>“{r.text}”</p>}
                {r.read && <div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="inline-flex items-center gap-1 text-sm text-mute"><Sparkles className="size-3.5" />{tr('Understood as')}</span><Badge tone={r.read.sure > 0.6 ? 'good' : 'warn'}>{say(service?.name ?? NOT_BOOKING[r.read.service] ?? r.read.service)}{r.read.sure <= 0.6 && tr(', please check')}</Badge>{r.read.area_value && <Badge>{r.read.area_value} {say(r.read.area_unit)}</Badge>}{r.read.crop && <Badge>{say(r.read.crop)}</Badge>}{r.read.wanted_on && <Badge>{day(r.read.wanted_on)}</Badge>}</div>}
                {r.close_note && <p lang="hi" className="mt-2 max-w-2xl rounded-xl bg-sunk px-3 py-2 text-mute">{r.close_note}</p>}
              </div>
              {r.status === 'new' ? <div className="flex flex-wrap gap-2"><a href={`tel:${r.phone}`}><Button look="soft" icon={Phone}>{tr('Call')}</Button></a><Button look="plain" busy={close.isPending && close.variables === r.id} onClick={() => close.mutate(r.id)}>{tr('Mark handled')}</Button><Button look="danger" icon={SearchX} onClick={() => setNo(r)}>{tr('No machine free')}</Button>
                <Button onClick={() => setBook({ request_id: r.id, farmer: r.farmer, phone: r.phone, service: service?.code, crop: r.read?.crop, wanted_on: r.read?.wanted_on, area_value: r.read?.area_value, area_unit: r.read?.area_unit })}>{tr('Book')}</Button></div> : r.ticket_no ? <Badge tone="good">{tr('Ticket {0}', r.ticket_no)}</Badge> : <Badge tone={r.close_reason === 'no_machine' ? 'bad' : 'idle'}>{r.close_note && r.close_reason ? say(WHY[r.close_reason]) : tr('Handled')}</Badge>}
            </Card></motion.li>
          )
        })}</AnimatePresence></ul>
      ) : <Card><Empty icon={Inbox} title={show === 'new' ? tr('Nobody is waiting') : tr('Nothing here yet')}>{tr('New calls and messages appear here by themselves.')}</Empty></Card>}</Load>
      <AddRequest open={adding} onClose={() => setAdding(false)} />
      <Goodbye open={!!no} onClose={() => setNo(undefined)} path={`/requests/${no?.id}/close`} title={tr('Say no to this request')} note={tr('{0} gets this message, and the request is closed.', no?.farmer?.name ?? no?.phone)} yes={tr('Send and close')} done={tr('Closed. The farmer has a message.')} />
      <BookingForm open={!!book} first={book} onClose={() => setBook(undefined)} />
    </>
  )
}

function AddRequest({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [channel, setChannel] = useState('call'), [phone, setPhone] = useState(''), [text, setText] = useState(''), [bad, setBad] = useState(''), [audio, setAudio] = useState('')
  const done = () => { setPhone(''); setText(''); setAudio(''); setChannel('call'); onClose() }
  const save = useSave(() => audio ? api('/requests/voice', { phone, audio }) : api('/requests', { channel, phone, text: text.trim() || null }), () => audio ? tr('Saved. The words will appear in a moment.') : tr('Request saved'), done)
  return (
    <Modal open={open} onClose={onClose} title={tr('Add a request')} note={tr('Even a missed call counts. Write the number and it can\'t be forgotten.')}>
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!/^[6-9]\d{9}$/.test(phone)) { setBad(tr('Enter a 10-digit mobile number')); return } save.mutate(undefined) }}>
        <div className="grid gap-4 sm:grid-cols-2"><Field label={tr('How did they reach us?')}>{(a) => <Select {...a} value={audio ? 'voice' : channel} disabled={!!audio} onChange={(e) => setChannel(e.target.value)}>{Object.entries(CHANNEL).filter(([k]) => k !== 'portal').map(([k, [, n]]) => <option key={k} value={k}>{say(n)}</option>)}</Select>}</Field>
          <Field label={tr('Mobile number')} error={bad}>{(a) => <Input {...a} value={phone} onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '')); setBad('') }} maxLength={10} inputMode="numeric" />}</Field></div>
        {!audio && <Field label={tr('What did they say?')} hint={tr('Hindi, Hinglish or English. We pick out the machine, area, crop and date.')}>{(a) => <TextArea {...a} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder={tr('Kal subah 12 bigha ke liye seed drill chahiye')} />}</Field>}
        <div className="flex flex-wrap items-center justify-between gap-2"><Recorder value={audio} onChange={setAudio} /><Button type="submit" busy={save.isPending} className="ml-auto">{tr('Save request')}</Button></div>
      </form>
    </Modal>
  )
}
