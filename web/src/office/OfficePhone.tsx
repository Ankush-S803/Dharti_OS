import { PhoneMissed } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ago, showError } from '@/lib/api'
import { missedCalls, type CallState } from '@/lib/native'
import { Button, Card } from '@/ui/kit'
import { tr } from '@/lib/tr'

/** Only in the Android app: the phone that farmers ring puts its missed calls into Requests by itself. */
export function OfficePhone() {
  const [s, set] = useState<CallState>(), [busy, setBusy] = useState(false)
  useEffect(() => { const look = () => missedCalls.state().then(set).catch(() => {}); look(); document.addEventListener('visibilitychange', look); return () => document.removeEventListener('visibilitychange', look) }, [])
  if (!s) return null
  const press = async () => {
    setBusy(true)
    try {
      const next = s.on ? await missedCalls.stop() : await missedCalls.start()
      set(next)
      if (!s.on) toast[next.on ? 'success' : 'error'](next.on ? tr('Missed calls on this phone now come into Requests.') : tr('Allow phone and call log to use this.'))
    } catch (e) { showError(e) } finally { setBusy(false) }
  }
  return (
    <Card className="mb-4 flex flex-wrap items-center gap-4 p-4">
      <span className={`grid size-11 place-items-center rounded-2xl ${s.on ? 'bg-brand-soft text-brand' : 'bg-sunk text-mute'}`}><PhoneMissed className="size-5" aria-hidden="true" /></span>
      <div className="min-w-52 flex-1"><p className="font-semibold">{s.on ? tr('Missed calls come in by themselves') : tr('Is this the phone farmers ring?')}</p>
        <p className="text-sm text-mute">{!s.on ? tr('Turn this on and every call nobody picks up becomes a request. Only missed calls are sent, and only from now on.') : s.problem === 'signin' ? tr('Sign in again, then turn this off and on.') : s.waiting ? tr('{0} calls will be sent when the office answers.', s.waiting) : s.sentAt ? tr('Last call sent {0}', ago(new Date(s.sentAt).toISOString())) : tr('No missed call yet.')}</p></div>
      <Button look={s.on ? 'plain' : 'soft'} busy={busy} onClick={press}>{s.on ? tr('Turn off') : tr('Turn on')}</Button>
    </Card>
  )
}
