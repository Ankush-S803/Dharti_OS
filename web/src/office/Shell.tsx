import * as Dialog from '@radix-ui/react-dialog'
import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { CalendarRange, CloudRain, HandCoins, Inbox, KeyRound, LayoutDashboard, LogOut, Map as MapIcon, Menu, MessageCircle, ReceiptIndianRupee, Settings2, Smartphone, SprayCan, Ticket, Tractor, Users, Wrench, X, type LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { api } from '@/lib/api'
import { native } from '@/lib/native'
import { signOut, useLive, useMe, type Role } from '@/lib/session'
import { LangButton } from '@/ui/Lang'
import { cn, ThemeSwitch } from '@/ui/kit'
import { Logo } from '@/ui/Mascot'
import { Password } from '@/ui/Password'
import { say, tr } from '@/lib/tr'

export type Todo = { requests: number; waiting: number; jobs_today: number; late_tools: number; breakdowns: number; low_parts: number }
export const useTodo = (on = true) => useQuery({ queryKey: ['todo'], queryFn: () => api<Todo>('/todo'), enabled: on, refetchInterval: 60_000 })

type Item = { to: string; name: string; icon: LucideIcon; roles: Role[]; count?: keyof Todo }
const O: Role[] = ['owner'], D: Role[] = ['owner', 'staff'], W: Role[] = ['owner', 'staff', 'mechanic']
const GROUPS: [string, Item[]][] = [
  ['Work', [
    { to: '/app', name: 'Dashboard', icon: LayoutDashboard, roles: O }, { to: '/app/requests', name: 'Requests', icon: Inbox, roles: D, count: 'requests' }, { to: '/app/bookings', name: 'Bookings', icon: Ticket, roles: D, count: 'waiting' },
    { to: '/app/schedule', name: 'Schedule', icon: CalendarRange, roles: D }, { to: '/app/map', name: 'Map', icon: MapIcon, roles: D }, { to: '/app/rain', name: 'Rain', icon: CloudRain, roles: D },
  ]],
  ['Things', [{ to: '/app/farmers', name: 'Farmers', icon: Users, roles: D }, { to: '/app/machines', name: 'Machines', icon: Tractor, roles: D }, { to: '/app/tools', name: 'Small tools', icon: SprayCan, roles: D, count: 'late_tools' }, { to: '/app/workshop', name: 'Workshop', icon: Wrench, roles: W, count: 'breakdowns' }]],
  ['Money', [{ to: '/app/bills', name: 'Bills', icon: ReceiptIndianRupee, roles: D }, { to: '/app/money', name: 'Pay and loans', icon: HandCoins, roles: O }]],
  ['Office', [{ to: '/app/messages', name: 'Messages', icon: MessageCircle, roles: D }, { to: '/app/team', name: 'Team and settings', icon: Settings2, roles: O }, ...(native ? [] : [{ to: '/app/phone', name: 'Phone app', icon: Smartphone, roles: W }])]],
]
const ROLE = { owner: 'Owner', staff: 'Office', mechanic: 'Mechanic', operator: 'Operator', farmer: 'Farmer' }

function Side({ onPick, id }: { onPick?: () => void; id: string }) {
  const me = useMe(), path = useLocation({ select: (l) => l.pathname }), todo = useTodo(me?.role !== 'mechanic').data
  if (!me) return null
  return (
    <div className="field-night flex h-full flex-col overflow-y-auto px-3 pb-3 pt-4">
      <Link to="/" className="px-2"><Logo light /></Link>
      <nav aria-label={tr('Office')} className="mt-4 grid gap-3.5">
        {GROUPS.map(([title, items]) => {
          const mine = items.filter((i) => i.roles.includes(me.role))
          return mine.length > 0 && (
            <div key={title}><p className="mb-0.5 px-3 text-[13px] font-semibold opacity-60">{say(title)}</p>
              {mine.map(({ to, name, icon: Icon, count }) => {
                const on = to === '/app' ? path === '/app' : path.startsWith(to), n = count && todo?.[count]
                return (
                  <Link key={to} to={to} onClick={onPick} aria-current={on ? 'page' : undefined} className={cn('relative flex items-center gap-3 rounded-xl px-3 py-1.5 font-medium', on ? 'text-[#123b29]' : 'text-white/85 hover:bg-white/10')}>
                    {on && <motion.span layoutId={`nav-${id}`} className="absolute inset-0 rounded-xl bg-white shadow" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
                    <Icon className="relative size-[18px]" aria-hidden="true" /><span className="relative flex-1">{say(name)}</span>
                    {!!n && <span className={cn('num relative rounded-full px-2 text-[13px] font-bold', on ? 'bg-[#123b29] text-white' : 'bg-[#e0a100] text-[#1b1400]')}>{n}</span>}
                  </Link>
                )
              })}
            </div>
          )
        })}
      </nav>
      <div className="mt-auto pt-3"><p className="glass rounded-xl px-3 py-2 text-sm leading-snug">{todo?.breakdowns ? tr('A machine is broken. Plan again so nobody waits.') : todo?.requests ? tr('{0} {1} waiting for a call back.', todo.requests, todo.requests === 1 ? tr('person is') : tr('people are')) : tr('All calm. Every request has an answer.')}</p></div>
    </div>
  )
}

export default function Shell() {
  const me = useMe(), [open, setOpen] = useState(false), [login, setLogin] = useState(false)
  useLive()
  if (!me) return null
  return (
    <div className="min-h-dvh lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3">{tr('Skip to the page')}</a>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 lg:block"><Side id="wide" /></aside>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/45 backdrop-blur-sm" />
          <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-72"><Dialog.Title className="sr-only">{tr('Menu')}</Dialog.Title><Side id="small" onPick={() => setOpen(false)} /><Dialog.Close aria-label={tr('Close menu')} className="absolute right-3 top-6 grid size-9 place-items-center rounded-lg text-white"><X className="size-5" /></Dialog.Close></Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b bg-page/85 px-4 backdrop-blur-md sm:px-7">
        <div className="flex items-center gap-3"><button aria-label={tr('Open menu')} className="grid size-10 place-items-center rounded-xl border bg-card lg:hidden" onClick={() => setOpen(true)}><Menu className="size-5" /></button><p className="hidden font-semibold text-mute sm:block">{tr('Dharti Agri Rentals, Indore')}</p></div>
        <div className="flex items-center gap-1.5 sm:gap-2"><LangButton /><ThemeSwitch />
          <div className="flex items-center gap-2.5"><span className="grid size-9 place-items-center rounded-full bg-brand font-bold text-brand-ink" aria-hidden="true">{me.name[0]}</span><div className="hidden leading-tight sm:block"><p className="font-semibold">{me.name}</p><p className="num text-sm text-mute">{say(ROLE[me.role])}, {me.login_id}</p></div></div>
          <button aria-label={tr('My login')} title={tr('My login')} onClick={() => setLogin(true)} className="grid size-9 place-items-center rounded-lg text-mute hover:bg-sunk hover:text-ink"><KeyRound className="size-[18px]" /></button>
          <button aria-label={tr('Sign out')} title={tr('Sign out')} onClick={signOut} className="grid size-9 place-items-center rounded-lg text-mute hover:bg-sunk hover:text-ink"><LogOut className="size-[18px]" /></button>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1320px] px-4 py-5 sm:px-7"><Outlet /></main>
      <Password open={login} onClose={() => setLogin(false)} />
    </div>
  )
}
