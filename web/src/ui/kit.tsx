// The design system: every screen is built from these pieces.
import * as Dialog from '@radix-ui/react-dialog'
import { clsx } from 'clsx'
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Monitor, Moon, Search, Sun, X, type LucideIcon } from 'lucide-react'
import { animate, motion } from 'motion/react'
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react'
import { twMerge } from 'tailwind-merge'
import { setTheme, useTheme, type Theme } from '@/lib/theme'
import { say, tr } from '@/lib/tr'

export const cn = (...a: any[]) => twMerge(clsx(a))

type Look = 'main' | 'soft' | 'plain' | 'danger' | 'glass' | 'white'
const LOOKS: Record<Look, string> = {
  main: 'bg-brand text-brand-ink hover:brightness-110 shadow-sm', soft: 'bg-card border text-ink hover:bg-sunk', plain: 'text-mute hover:bg-sunk hover:text-ink',
  danger: 'bg-brick-soft text-brick hover:brightness-95 dark:hover:brightness-125', glass: 'glass text-white hover:bg-white/20', white: 'bg-white text-[#123b29] hover:bg-[#fbf0cf]',
}
export function Button({ look = 'main', size = 'md', busy, icon: Icon, className, children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; size?: 'sm' | 'md' | 'lg'; busy?: boolean; icon?: LucideIcon }) {
  return (
    <button type="button" disabled={disabled || busy} aria-busy={busy} {...p}
      className={cn('inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-55 disabled:active:scale-100', size === 'sm' ? 'h-9 px-3 text-sm' : size === 'lg' ? 'h-12 px-6 text-base' : 'h-10 px-4 text-[15px]', LOOKS[look], className)}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : Icon && <Icon className="size-4" aria-hidden="true" />}{children}
    </button>
  )
}

export const Card = ({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('rounded-2xl border bg-card shadow-lift', className)}>{children}</div>
)

export function PageHead({ title, note, children, back }: { title: ReactNode; note?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">{back}<h1 className="text-[26px]">{title}</h1>{note && <p className="max-w-2xl text-mute">{note}</p>}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </header>
  )
}

const TONES = { good: 'bg-brand-soft text-brand', warn: 'bg-haldi-soft text-haldi-ink', bad: 'bg-brick-soft text-brick', info: 'bg-sky-soft text-sky', idle: 'bg-sunk text-mute' }
export type Tone = keyof typeof TONES
export const Badge = ({ tone = 'idle', children, icon: Icon }: { tone?: Tone; children: ReactNode; icon?: LucideIcon }) => (
  <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold', TONES[tone])}>{Icon && <Icon className="size-3.5" aria-hidden="true" />}{children}</span>
)
export const STATUS: Record<string, [string, Tone]> = {
  waiting: ['Waiting', 'warn'], scheduled: ['Time fixed', 'info'], in_progress: ['Working now', 'good'], done: ['Done', 'idle'], cancelled: ['Cancelled', 'bad'],
  paid: ['Paid', 'good'], due: ['Not paid yet', 'warn'], overdue: ['Overdue', 'bad'],
}
export const Status = ({ is }: { is: string }) => <Badge tone={STATUS[is][1]}>{say(STATUS[is][0])}</Badge>

/** Counts up once when the number changes, so the eye catches what moved. */
export function Count({ value, show }: { value: number; show: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null), last = useRef(0)
  useEffect(() => {
    const el = ref.current!
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { el.textContent = show(value); last.current = value; return }
    const c = animate(last.current, value, { duration: 0.7, ease: [0.2, 0.8, 0.2, 1], onUpdate: (v) => { el.textContent = show(Math.round(v)) }, onComplete: () => { el.textContent = show(value) } })
    last.current = value
    return () => c.stop()
  }, [value])
  return <span ref={ref} className="num">{show(value)}</span>
}

/** Figures that belong together sit in one strip, like a line in a ledger. */
export const Stats = ({ className, children }: { className?: string; children: ReactNode }) => <Card className={cn('grid gap-px overflow-hidden bg-line', className)}>{children}</Card>
export const Stat = ({ label, value, show, note, bad }: { label: string; value: number; show: (n: number) => string; note?: ReactNode; bad?: boolean }) => (
  <div className="bg-card px-4 py-3 sm:px-5">
    <p className="font-medium text-mute">{label}</p>
    <p className={cn('font-head text-[26px] font-bold leading-tight', bad && 'text-brick')}><Count value={value} show={show} /></p>
    {note && <p className="text-sm text-mute">{note}</p>}
  </div>
)

const BOX = 'h-11 w-full rounded-xl border bg-card px-3.5 text-[15px] text-ink outline-none transition placeholder:text-mute/70 focus:border-brand focus:ring-3 focus:ring-brand/20 aria-[invalid=true]:border-brick disabled:opacity-60'
type InputProps = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement>; icon?: LucideIcon; end?: ReactNode }
export const Input = ({ icon: Icon, end, className, ...p }: InputProps) => (
  <span className="relative block">
    {Icon && <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mute" aria-hidden="true" />}
    <input {...p} className={cn(BOX, Icon && 'pl-10', end && 'pr-12', className)} />{end && <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{end}</span>}
  </span>
)
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) => <select {...p} className={cn(BOX, 'pr-8', className)} />
export const TextArea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) => <textarea {...p} className={cn(BOX, 'h-auto min-h-24 py-2.5', className)} />

/** Label, control, hint and error in one place, wired for screen readers. */
export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: ReactNode; className?: string; children: (a: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block font-semibold">{label}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': error || hint ? `${id}-n` : undefined })}
      {(error || hint) && <p id={`${id}-n`} role={error ? 'alert' : undefined} className={cn('mt-1 text-sm', error ? 'text-brick' : 'text-mute')}>{error ? say(error) : hint}</p>}
    </div>
  )
}

export const SearchBox = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <Input type="search" icon={Search} aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 sm:min-w-72" />
)

export function Modal({ open, onClose, title, note, children, wide }: { open: boolean; onClose: () => void; title: string; note?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay asChild><motion.div className="fixed inset-0 z-50 bg-[#0b1a11]/45 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} /></Dialog.Overlay>
        <Dialog.Content asChild aria-describedby={undefined}>
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className={cn('fixed inset-x-3 bottom-3 z-50 mx-auto max-h-[88dvh] overflow-y-auto rounded-3xl border bg-card p-5 shadow-2xl sm:bottom-auto sm:top-[8dvh] sm:p-6', wide ? 'max-w-3xl' : 'max-w-lg')}>
            <div className="mb-4 flex items-start justify-between gap-4">
              <div><Dialog.Title className="text-xl">{title}</Dialog.Title>{note && <p className="text-mute">{note}</p>}</div>
              <Dialog.Close asChild><button aria-label={tr('Close')} className="grid size-9 shrink-0 place-items-center rounded-lg text-mute hover:bg-sunk"><X className="size-5" /></button></Dialog.Close>
            </div>
            {children}
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Asks before anything that cannot be taken back. */
export function Confirm({ open, onClose, title, children, yes, onYes, busy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; yes: string; onYes: () => void; busy?: boolean }) {
  return <Modal open={open} onClose={onClose} title={title}><div className="text-mute">{children}</div><div className="mt-5 flex justify-end gap-2"><Button look="soft" onClick={onClose}>{tr('Go back')}</Button><Button look="danger" busy={busy} onClick={onYes}>{yes}</Button></div></Modal>
}

export function Pills<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string }) {
  const id = useId()
  return (
    <div role="group" aria-label={label} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sunk p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cn('relative whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[15px] font-semibold transition-colors', v === value ? 'text-ink' : 'text-mute hover:text-ink')}>
          {v === value && <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-card shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}<span className="relative">{text}</span>
        </button>
      ))}
    </div>
  )
}

export function Table({ head, children, empty, busy }: { head: ReactNode[]; children: ReactNode[]; empty?: ReactNode; busy?: boolean }) {
  return (
    <Card className="overflow-hidden">
      <div tabIndex={0} className="overflow-x-auto">
        <table className="w-full min-w-140 text-left">
          <thead className="bg-sunk/70 text-sm text-mute"><tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y [&_td]:px-4 [&_td]:py-2 [&_tr]:transition-colors hover:[&_tr]:bg-sunk/45">
            {busy ? [...Array(6)].map((_, i) => <tr key={i}><td colSpan={head.length}><div className="skeleton h-6 rounded-md" /></td></tr>) : children}
          </tbody>
        </table>
      </div>
      {!busy && !children.length && empty}
    </Card>
  )
}

export const Empty = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center px-6 py-12 text-center"><span className="mb-3 grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand"><Icon className="size-6" /></span><p className="font-head text-lg font-bold">{title}</p><div className="max-w-sm text-mute">{children}</div></div>
)

export const Pager = ({ page, total, size = 25, onPage }: { page: number; total: number; size?: number; onPage: (p: number) => void }) => total <= size ? null : (
  <nav aria-label={tr('Pages')} className="mt-3 flex items-center justify-end gap-2 text-mute">
    <span className="num text-sm">{tr('{0} to {1} of {2}', (page - 1) * size + 1, Math.min(page * size, total), total.toLocaleString('en-IN'))}</span>
    <Button look="soft" size="sm" aria-label={tr('Previous page')} disabled={page === 1} onClick={() => onPage(page - 1)} icon={ChevronLeft} /><Button look="soft" size="sm" aria-label={tr('Next page')} disabled={page * size >= total} onClick={() => onPage(page + 1)} icon={ChevronRight} />
  </nav>
)

/** One place for loading and failed states, so no screen is ever blank. */
export function Load<T>({ q, children, rows = 3 }: { q: { data?: T; error: Error | null; isPending: boolean; refetch: () => void }; children: (d: T) => ReactNode; rows?: number }) {
  if (q.data !== undefined) return <>{children(q.data)}</>
  if (q.error) return <Card><Empty icon={AlertTriangle} title={tr('This did not load')}><p>{say(q.error.message)}</p><Button className="mt-4" look="soft" onClick={() => q.refetch()}>{tr('Try again')}</Button></Empty></Card>
  return <div className="grid gap-3" role="status" aria-label={tr('Loading')}>{[...Array(rows)].map((_, i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}</div>
}

const THEMES: [Theme, LucideIcon, string][] = [['light', Sun, 'Light'], ['system', Monitor, 'Same as device'], ['dark', Moon, 'Dark']]
export function ThemeSwitch({ onDark = false }: { onDark?: boolean }) {
  const theme = useTheme(), id = useId()
  return (
    <div role="group" aria-label={tr('Theme')} className={cn('flex rounded-full p-1', onDark ? 'glass' : 'bg-sunk')}>
      {THEMES.map(([t, Icon, name]) => (
        <button key={t} type="button" title={say(name)} aria-label={say(name)} aria-pressed={theme === t} onClick={() => setTheme(t)} className={cn('relative grid size-7 place-items-center rounded-full', theme === t ? (onDark ? 'text-[#123b29]' : 'text-ink') : onDark ? 'text-white/75' : 'text-mute')}>
          {theme === t && <motion.span layoutId={id} className={cn('absolute inset-0 rounded-full shadow-sm', onDark ? 'bg-white' : 'bg-card')} transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}<Icon className="relative size-3.5" />
        </button>
      ))}
    </div>
  )
}
