import { Mic, Pause, Play, Square, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { showError } from '@/lib/api'
import { native, sound } from '@/lib/native'
import { tr } from '@/lib/tr'
import { Button } from './kit'

const LONGEST = 180, BIGGEST = 5_000_000
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Plays a saved voice note. The app has to fetch it with its own sign-in; a browser sends its cookie by itself. */
export function VoiceNote({ src, label }: { src: string; label: string }) {
  const el = useRef<HTMLAudioElement>(null), [url, setUrl] = useState(''), [on, setOn] = useState(false), [at, setAt] = useState(0), [busy, setBusy] = useState(false)
  const press = async () => {
    const a = el.current!
    if (on) { a.pause(); return }
    try {
      if (!url) { setBusy(true); const u = src.startsWith('/') && native ? await sound(src) : src; setUrl(u); a.src = u }
      await a.play()
    } catch { toast.error(tr('This voice note does not play here. Try another browser.')) } finally { setBusy(false) }
  }
  return (
    <span className="inline-flex items-center gap-2.5 rounded-full bg-sunk py-1 pl-1 pr-3.5">
      <Button look="soft" className="size-10 rounded-full p-0" aria-label={on ? tr('Stop the voice note') : label} busy={busy} icon={on ? Pause : Play} onClick={press} />
      <span className="num text-sm text-mute" aria-hidden="true">{time(at)}</span>
      <audio ref={el} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0) }} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} />
    </span>
  )
}

const asData = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(b) })

/** Records a voice note, or takes one that was saved from WhatsApp. */
export function Recorder({ value, onChange }: { value: string; onChange: (data: string) => void }) {
  const [since, setSince] = useState(0), [now, setNow] = useState(0), rec = useRef<MediaRecorder>(null), file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!since) return
    const t = setInterval(() => { setNow(Date.now()); if (Date.now() - since > LONGEST * 1000) rec.current?.stop() }, 250)
    return () => clearInterval(t)
  }, [since])
  useEffect(() => () => { if (rec.current?.state === 'recording') { rec.current.onstop = null; rec.current.stop() } rec.current?.stream.getTracks().forEach((t) => t.stop()) }, [])
  const take = async (b: Blob) => { if (b.size > BIGGEST) toast.error(tr('Choose a voice note under 5 MB.')); else onChange(await asData(b)) }
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { toast.error(tr('The microphone works only on a secure (https) address. Choose a saved voice note instead.')); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } }), r = rec.current = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }), parts: Blob[] = []
      r.ondataavailable = (e) => parts.push(e.data)
      r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); setSince(0); take(new Blob(parts, { type: r.mimeType })).catch(showError) }
      r.start(); setNow(Date.now()); setSince(Date.now())
    } catch { toast.error(tr('Allow the microphone to use this.')) }
  }
  if (value) return <div className="flex flex-wrap items-center gap-2"><VoiceNote src={value} label={tr('Play the voice note')} /><Button look="plain" onClick={() => onChange('')}>{tr('Remove')}</Button></div>
  return (
    <div className="flex flex-wrap items-center gap-2">
      {since ? <Button look="danger" icon={Square} onClick={() => rec.current?.stop()}>{tr('Stop')} <span className="num" aria-hidden="true">{time((now - since) / 1000)}</span></Button> : <>
        <Button look="soft" icon={Mic} onClick={start}>{tr('Record a voice note')}</Button>
        <Button look="plain" icon={Upload} onClick={() => file.current?.click()}>{tr('Choose a saved one')}</Button></>}
      <input ref={file} type="file" accept="audio/*,.ogg,.opus,.m4a,.amr" hidden aria-label={tr('Choose a saved one')} onChange={(e) => { const f = e.target.files?.[0]; if (f) take(f).catch(showError); e.target.value = '' }} />
    </div>
  )
}
