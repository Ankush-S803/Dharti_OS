import { useState } from 'react'
import { useMe } from '@/lib/session'
import { usePost } from '@/lib/use'
import { Button, Field, Input, Modal } from './kit'
import { tr } from '@/lib/tr'

/** Everyone can see their login ID and change their own password. */
export function Password({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe()
  return <Modal open={open} onClose={onClose} title={tr('My login')} note={me && tr('Login ID {0}, mobile {1}. Both work when you sign in.', me.login_id, me.phone)}>{open && <Inside onClose={onClose} />}</Modal>
}
function Inside({ onClose }: { onClose: () => void }) {
  const [old, setOld] = useState(''), [fresh, setFresh] = useState(''), save = usePost('/auth/password', tr('Password changed'), onClose)
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ old, new: fresh }) }}>
      <Field label={tr('Password you use now')}>{(a) => <Input {...a} type="password" autoComplete="current-password" required value={old} onChange={(e) => setOld(e.target.value)} />}</Field>
      <Field label={tr('New password')} hint={tr('At least 8 characters')}>{(a) => <Input {...a} type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={fresh} onChange={(e) => setFresh(e.target.value)} />}</Field>
      <Button type="submit" busy={save.isPending} disabled={!old || fresh.length < 8}>{tr('Change password')}</Button>
    </form>
  )
}
