import { useNavigate, useSearch } from '@tanstack/react-router'
import { QrCode, Server } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { queryClient } from '@/lib/api'
import { connect, server, tidyAddress } from '@/lib/native'
import { Button, Field, Input } from '@/ui/kit'
import { Lang } from '@/ui/Lang'
import { Logo, Mascot } from '@/ui/Mascot'
import { Scene } from './Scene'

/** The first screen of the Android app: which office does this phone belong to? */
export default function Connect() {
  const { t, i18n } = useTranslation(), go = useNavigate(), link = (useSearch({ strict: false }) as { server?: string }).server ?? ''
  const [address, setAddress] = useState(link || server()), [bad, setBad] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (link) setAddress(link) }, [link])
  const save = async () => {
    const a = tidyAddress(address)
    if (!a) { setBad(t('app.type')); return }
    setBusy(true)
    const ok = await connect(a)
    setBusy(false)
    if (!ok) { setBad(t('app.noAnswer')); return }
    queryClient.clear()
    go({ to: '/start' })
  }
  return (
    <main lang={i18n.language} className="field-night relative flex min-h-(--screen) flex-col overflow-hidden px-5 pb-6 pt-5">
      <div className="relative z-10 flex items-center justify-between"><Logo light /><div className="text-ink"><Lang /></div></div>
      <Scene />
      <div className="relative z-10 mx-auto mt-8 w-full max-w-md">
        <motion.div initial={{ x: -60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 90, damping: 16 }}><Mascot size={112} /></motion.div>
        <h1 className="mt-4 text-[32px]">{t('app.title')}</h1><p className="mt-1 text-lg opacity-90">{t('app.note')}</p>
        <form className="mt-5 grid gap-4 rounded-3xl bg-card p-5 text-ink shadow-2xl" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
          <p className="flex gap-3"><QrCode className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden="true" /><span>{t('app.scan')}</span></p>
          <Field label={t('app.address')} error={bad} hint={t('app.example')}>{(a) => <Input {...a} icon={Server} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="192.168.1.5" value={address} onChange={(e) => { setAddress(e.target.value); setBad('') }} className="num h-12 text-base" />}</Field>
          <Button type="submit" size="lg" busy={busy}>{t('app.connect')}</Button>
        </form>
      </div>
    </main>
  )
}
