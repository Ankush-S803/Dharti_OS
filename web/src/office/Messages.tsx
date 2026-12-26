import { useQuery } from '@tanstack/react-query'
import { CheckCheck, Clock3, MessageCircle, PhoneCall } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { ago, api, clock, day } from '@/lib/api'
import { Badge, Button, Card, cn, Empty, Load, PageHead } from '@/ui/kit'
import { tr } from '@/lib/tr'

type Msg = { id: number; farmer: string | null; phone: string; kind: string; body: string; status: string; channel: string | null; at: string }
export default function Messages() {
  const q = useQuery({ queryKey: ['messages'], queryFn: () => api<Msg[]>('/messages') }), [phone, setPhone] = useState<string>()
  return (
    <>
      <PageHead title={tr('Messages')} note={tr('What farmers get, in Hindi. Until WhatsApp is connected, they are only saved here.')} />
      <Load q={q}>{(all) => {
        const chats = [...Map.groupBy(all, (m) => m.phone).entries()], now = phone ?? chats[0]?.[0]
        return !chats.length ? <Card><Empty icon={MessageCircle} title={tr('No messages yet')}>{tr('They are sent when someone books, gets a time, or gets a bill.')}</Empty></Card> : <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
          <Card className="max-h-[max(420px,calc(100dvh-180px))] overflow-y-auto p-2"><ul>{chats.map(([p, m]) => <li key={p}><button onClick={() => setPhone(p)} aria-current={p === now} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-sunk', p === now && 'bg-brand-soft hover:bg-brand-soft')}><span className="grid size-10 shrink-0 place-items-center rounded-full bg-haldi-soft font-bold text-haldi-ink">{(m[0].farmer ?? '#')[0]}</span><span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><strong className="font-semibold">{m[0].farmer ?? p}</strong><span className="shrink-0 text-sm text-mute">{ago(m[0].at)}</span></span><span className="block truncate text-mute" lang="hi">{m[0].body}</span></span>{m[0].status === 'failed' && <Badge tone="bad">{tr('Not sent')}</Badge>}</button></li>)}</ul></Card>
          <Chat key={now} phone={now} msgs={all.filter((m) => m.phone === now).toReversed()} />
        </div>
      }}</Load>
    </>
  )
}

/** What this farmer received, oldest first, with the ticks WhatsApp sends back. */
function Chat({ phone, msgs }: { phone: string; msgs: Msg[] }) {
  return (
    <Card className="flex h-[max(420px,calc(100dvh-180px))] flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5"><div><p className="font-semibold leading-tight">{msgs[0]?.farmer ?? tr('New number')}</p><p className="num text-sm text-mute">{phone}</p></div><a href={`tel:${phone}`}><Button look="soft" size="sm" icon={PhoneCall}>{tr('Call')}</Button></a></div>
      <ul className="flex flex-1 flex-col-reverse gap-2 overflow-y-auto bg-sunk/60 p-4">{msgs.toReversed().map((m) => <motion.li key={m.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="max-w-[88%] self-start rounded-2xl first:mb-auto rounded-tl-sm border bg-card px-3.5 py-2"><p lang="hi" className="whitespace-pre-line break-words">{m.body}</p><p className="num mt-0.5 flex items-center justify-end gap-1 text-xs text-mute">{m.status === 'failed' && <span className="font-semibold text-brick">{tr('Not sent')}</span>}{day(m.at)}, {clock(m.at)}{m.status === 'queued' ? <Clock3 className="size-3.5" aria-label={tr('Waiting to send')} /> : m.status !== 'failed' && <CheckCheck className={cn('size-3.5', m.status === 'read' && 'text-sky')} aria-label={m.status === 'read' ? tr('Read') : tr('Sent')} />}</p></motion.li>)}</ul>
    </Card>
  )
}
