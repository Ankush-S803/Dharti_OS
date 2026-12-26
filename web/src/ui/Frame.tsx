// The pages of a farmer and an operator: a side menu on a computer, a row of buttons on a phone.
import { Link } from '@tanstack/react-router'
import { KeyRound, LogOut, type LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMe } from '@/lib/session'
import { cn, ThemeSwitch } from './kit'
import { LangButton } from './Lang'
import { Logo } from './Mascot'
import { Password } from './Password'
import { tr } from '@/lib/tr'

export type Entry<T extends string> = { key: T; name: string; icon: LucideIcon; count?: number }
const round = 'grid size-9 shrink-0 place-items-center rounded-lg text-mute hover:bg-sunk hover:text-ink'

export function Frame<T extends string>({ items, value, onPick, onOut, children }: { items: Entry<T>[]; value: T; onPick: (k: T) => void; onOut: () => void; children: ReactNode }) {
  const { t, i18n } = useTranslation(), me = useMe(), [password, setPassword] = useState(false)
  const row = ({ key, name, icon: Icon, count }: Entry<T>, side: boolean) => (
    <button key={key} type="button" aria-current={key === value ? 'page' : undefined} onClick={() => onPick(key)}
      className={cn('relative flex items-center gap-2 whitespace-nowrap rounded-xl font-semibold', side ? 'w-full gap-3 px-3 py-2 text-left' : 'shrink-0 px-3 py-1.5 text-[15px]', key === value ? (side ? 'text-[#123b29]' : 'text-ink') : side ? 'text-white/85 hover:bg-white/10' : 'text-mute hover:text-ink')}>
      {key === value && <motion.span layoutId={side ? 'frame-side' : 'frame-row'} className={cn('absolute inset-0 rounded-xl', side ? 'bg-white shadow' : 'bg-card shadow-sm')} transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
      <Icon className="relative size-[18px]" aria-hidden="true" /><span className="relative flex-1">{name}</span>{!!count && <span className={cn('num relative rounded-full px-2 text-[13px] font-bold', key === value ? 'bg-brand text-brand-ink' : 'bg-[#e0a100] text-[#1b1400]')}>{count}</span>}
    </button>
  )
  return (
    <div lang={i18n.language} className="min-h-dvh lg:pl-60">
      <aside className="field-night fixed inset-y-0 left-0 z-30 hidden w-60 flex-col px-3 pb-4 pt-5 lg:flex"><Link to="/" className="px-2"><Logo light /></Link><nav aria-label={tr('Menu')} className="mt-6 grid gap-1">{items.map((x) => row(x, true))}</nav></aside>
      <header className="no-print sticky top-0 z-20 border-b bg-page/90 backdrop-blur-md">
        <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
          <Link to="/" aria-label={tr('Home')} className="max-[400px]:hidden lg:hidden"><Logo small /></Link>
          <div className="hidden min-w-0 leading-tight lg:block"><p className="truncate font-semibold">{me?.name}</p><p className="num text-sm text-mute">{me?.login_id}</p></div>
          <div className="ml-auto flex items-center gap-1.5"><LangButton /><ThemeSwitch /><button aria-label={tr('My login')} title={tr('My login')} onClick={() => setPassword(true)} className={round}><KeyRound className="size-[18px]" /></button><button aria-label={t('op.out')} title={t('op.out')} onClick={onOut} className={round}><LogOut className="size-[18px]" /></button></div>
        </div>
        <nav aria-label={tr('Menu')} className="flex gap-1 overflow-x-auto bg-sunk p-1 lg:hidden">{items.map((x) => row(x, false))}</nav>
      </header>
      {children}
      <Password open={password} onClose={() => setPassword(false)} />
    </div>
  )
}
