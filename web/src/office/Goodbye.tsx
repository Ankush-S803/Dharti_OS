import { useState } from 'react'
import { api } from '@/lib/api'
import { useSave } from '@/lib/use'
import { Button, Field, Modal, Pills, TextArea } from '@/ui/kit'
import { useLookups } from './BookingForm'
import { say, tr } from '@/lib/tr'

type Why = 'no_machine' | 'farmer' | 'other'
export const WHY: Record<string, string> = { no_machine: 'No machine free', farmer: 'Farmer asked', other: 'Other reason' }

/** Say no to a request or a booking. The farmer gets exactly these words, and sees them on their own page. */
export function Goodbye({ open, onClose, path, title, note, yes, done }: { open: boolean; onClose: () => void; path: string; title: string; note: string; yes: string; done: string }) {
  return <Modal open={open} onClose={onClose} title={title} note={note}>{open && <Inside onClose={onClose} path={path} yes={yes} done={done} />}</Modal>
}
function Inside({ onClose, path, yes, done }: { onClose: () => void; path: string; yes: string; done: string }) {
  const usual = useLookups().data?.no_machine ?? '', [why, setWhy] = useState<Why>('no_machine'), [words, setWords] = useState<string>()
  const text = words ?? (why === 'no_machine' ? usual : ''), short = text.trim().length > 0 && text.trim().length < 5, needed = why === 'other' && !text.trim()
  const save = useSave(() => api(path, { reason: why, message: text.trim() || null }), done, onClose)
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
      <Pills label={tr('Why?')} value={why} onChange={(v) => { setWhy(v); setWords(undefined) }} options={(Object.keys(WHY) as Why[]).map((k) => [k, say(WHY[k])])} />
      <Field label={tr('Message to the farmer')} hint={why === 'farmer' ? tr('Leave it empty to send only the usual message.') : tr('You can change these words.')} error={short ? tr('At least 5 letters') : undefined}>{(a) => <TextArea {...a} lang="hi" maxLength={300} value={text} onChange={(e) => setWords(e.target.value)} />}</Field>
      <div className="flex justify-end gap-2"><Button look="soft" onClick={onClose}>{tr('Go back')}</Button><Button type="submit" look="danger" busy={save.isPending} disabled={short || needed}>{yes}</Button></div>
    </form>
  )
}
