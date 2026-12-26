import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowLeft, Check, Eye, EyeOff, Lock, MessageSquareText, Phone, Server, UserRound } from 'lucide-react'
import { motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, ApiError } from '@/lib/api'
import { native } from '@/lib/native'
import { after, signedIn, type Me, type Role } from '@/lib/session'
import { Button, Field, Input, Select, ThemeSwitch } from '@/ui/kit'
import { LangButton } from '@/ui/Lang'
import { Logo } from '@/ui/Mascot'
import { useStart } from './Landing'
import { Scene } from './Scene'
import { tr, trx } from '@/lib/tr'

const DEMO: [Role, string][] = [['owner', 'Owner'], ['staff', 'Office'], ['operator', 'Operator'], ['mechanic', 'Mechanic'], ['farmer', 'Farmer']]
const phone = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number')

function Split({ children, title, points }: { children: ReactNode; title: string; points: string[] }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="night-sky relative hidden overflow-hidden px-12 py-8 lg:block">
        <Scene className="h-[max(380px,52%)]" align="xMaxYMax" />
        <div className="relative"><Link to="/" className="inline-block"><Logo light /></Link>
          <h2 className="mt-[6vh] max-w-lg text-balance text-[38px] leading-[1.12]">{title}</h2><ul className="mt-4 grid gap-2 text-[17px]">{points.map((p) => <li key={p} className="flex items-center gap-2.5"><Check className="size-5 text-[#f1cb6b]" />{p}</li>)}</ul></div>
      </aside>
      <main className="flex flex-col">
        <div className="flex items-center justify-between p-5">{native ? <Link to="/connect" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-mute hover:text-ink"><Server className="size-4" />{tr('Office address')}</Link> : <Link to="/" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-mute hover:text-ink"><ArrowLeft className="size-4" />{tr('Home')}</Link>}<div className="flex items-center gap-2"><LangButton /><ThemeSwitch /></div></div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center px-5 pb-10">{children}</div>
      </main>
    </div>
  )
}

const SecretInput = ({ field, ...p }: { field: any; placeholder: string; autoComplete: string; id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => {
  const [show, setShow] = useState(false)
  return <Input {...p} {...field} icon={Lock} type={show ? 'text' : 'password'} end={<button type="button" aria-label={show ? tr('Hide password') : tr('Show password')} onClick={() => setShow(!show)} className="grid size-9 place-items-center rounded-lg text-mute hover:bg-sunk">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>} />
}

const LoginForm = z.object({ login: z.string().trim().regex(/^([6-9]\d{9}|[a-z]{3}\d{3,6})$/i, 'Enter your 10-digit mobile number or your login ID'), password: z.string().min(1, 'Enter your password') })
export function Login() {
  const go = useNavigate(), start = useStart(), next = (useSearch({ strict: false }) as { next?: string }).next
  const f = useForm({ resolver: zodResolver(LoginForm), defaultValues: { login: '', password: '' } }), e = f.formState.errors
  const welcome = (me: Me) => { signedIn(me); toast.success(tr('Welcome back, {0}', me.name.split(' ')[0])); go(after(me, next)) }
  const login = useMutation({
    mutationFn: (v: z.infer<typeof LoginForm>) => api<Me>('/auth/login', v),
    onSuccess: welcome,
    onError: (x) => f.setError('password', { message: x.message }),
  })
  const demo = useMutation({ mutationFn: (role: Role) => api<Me>('/auth/demo', { role }), onSuccess: welcome, onError: (x) => toast.error(x.message) })
  return (
    <Split title={tr('Every farmer in one fair queue.')} points={[tr('No request lost, not even a missed call'), tr('No machine promised twice'), tr('Bills that come from the field record')]}>
      <h1 className="text-[28px]">{tr('Sign in')}</h1><p className="mb-4 text-mute">{next?.includes('book=1') ? tr('Sign in once, then choose your machine, date and time.') : tr('Use your mobile number or your login ID.')}</p>
      <form noValidate onSubmit={f.handleSubmit((v) => login.mutate(v))} className="grid gap-4">
        <Field label={tr('Mobile number or login ID')} error={e.login?.message}>{(a) => <Input {...a} {...f.register('login')} icon={UserRound} autoComplete="username" autoCapitalize="characters" maxLength={10} placeholder={tr('10-digit number or login ID')} />}</Field>
        <Field label={tr('Password')} error={e.password?.message} hint={tr('Forgot it? The office can set a new one for you.')}>{(a) => <SecretInput {...a} field={f.register('password')} placeholder={tr('Your password')} autoComplete="current-password" />}</Field>
        <Button type="submit" size="lg" busy={login.isPending}>{tr('Sign in')}</Button>
      </form>
      <p className="mt-5 text-mute">{trx('New here? {0}', <Link to="/signup" search={(next ? { next } : {}) as never} className="font-semibold text-brand hover:underline">{tr('Create account')}</Link>)}</p>
      {start.data?.demo && <section aria-label={tr('Demo login')} className="mt-5"><p className="mb-3 flex items-center gap-3 text-sm text-mute before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{tr('Demo login')}</p>
        <div className="grid grid-cols-5 gap-1.5">{DEMO.map(([role, name]) => <Button key={role} look="soft" size="sm" className="px-1 text-[13px]" disabled={demo.isPending} onClick={() => demo.mutate(role)}>{tr(name)}</Button>)}</div></section>}
    </Split>
  )
}

const SignUpForm = z.object({ name: z.string().trim().min(2, 'Enter your full name').max(60), phone, village_id: z.string().min(1, 'Choose your village'), password: z.string().min(8, 'Use at least 8 characters').max(128) })
export function SignUp() {
  const go = useNavigate(), start = useStart(), next = (useSearch({ strict: false }) as { next?: string }).next, [sent, setSent] = useState<string>(), [code, setCode] = useState(''), [bad, setBad] = useState('')
  const f = useForm({ resolver: zodResolver(SignUpForm), defaultValues: { name: '', phone: '', village_id: '', password: '' } }), e = f.formState.errors
  const welcome = (me: Me) => { signedIn(me); toast.success(tr('Account ready. Welcome, {0}', me.name.split(' ')[0])); go(after(me, next)) }
  const send = useMutation({
    mutationFn: (v: z.infer<typeof SignUpForm>) => api<{ code_sent: true } | ({ code_sent: false } & Me)>('/auth/signup', { ...v, village_id: Number(v.village_id) }),
    onSuccess: ({ code_sent, ...me }, v) => { if (!code_sent) return welcome(me as Me); setSent(v.phone); setCode(''); setBad('') },
    onError: (x) => f.setError(x instanceof ApiError && x.field && x.field in f.getValues() ? x.field as 'name' : 'phone', { message: x.message }),
  })
  const verify = useMutation({
    mutationFn: () => api<Me>('/auth/verify', { phone: sent, code }),
    onSuccess: welcome,
    onError: (x) => setBad(x.message),
  })
  return (
    <Split title={tr('Book from your phone. See your turn.')} points={[tr('Save your field once, in bigha or acres'), tr('Watch your ticket move up the queue'), tr('Every bill and payment in one khata')]}>
      {!sent ? (
        <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <div className="mb-4"><h1 className="text-[28px]">{tr('Create your farmer account')}</h1><p className="text-mute">{tr('Already a Dharti customer? Use the same number and your old bills will be here.')}</p></div>
          <form noValidate onSubmit={f.handleSubmit((v) => send.mutate(v))} className="grid gap-4">
            <Field label={tr('Full name')} error={e.name?.message}>{(a) => <Input {...a} {...f.register('name')} icon={UserRound} autoComplete="name" placeholder={tr('Ramesh Patel')} />}</Field>
            <Field label={tr('Mobile number')} error={e.phone?.message}>{(a) => <Input {...a} {...f.register('phone')} icon={Phone} inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder={tr('10-digit number')} />}</Field>
            <Field label={tr('Village')} error={e.village_id?.message}>{(a) => <Select {...a} {...f.register('village_id')}><option value="">{tr('Choose your village')}</option>{start.data?.villages.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.name_hi})</option>)}</Select>}</Field>
            <Field label={tr('Password')} error={e.password?.message} hint={tr('At least 8 characters')}>{(a) => <SecretInput {...a} field={f.register('password')} placeholder={tr('Choose a password')} autoComplete="new-password" />}</Field>
            <Button type="submit" size="lg" busy={send.isPending}>{tr('Create account')}</Button>
          </form>
          <p className="mt-5 text-mute">{trx('Already have an account? {0}', <Link to="/login" search={(next ? { next } : {}) as never} className="font-semibold text-brand hover:underline">{tr('Sign in')}</Link>)}</p>
          <p className="mt-1 text-sm text-mute">{tr('Work at Dharti? The owner makes your account.')}</p>
        </motion.div>
      ) : (
        <motion.div key="code" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }}>
          <div className="mb-6 text-center"><span className="mx-auto grid size-16 place-items-center rounded-2xl bg-brand-soft text-brand"><MessageSquareText className="size-8" /></span><h1 className="mt-4 text-[28px]">{tr('Enter the code')}</h1><p className="text-mute">{tr('We sent 6 digits to {0}. The code works for 10 minutes.', sent)}</p></div>
          <form noValidate onSubmit={(x) => { x.preventDefault(); if (code.length === 6) verify.mutate(); else setBad(tr('Enter all 6 digits')) }} className="grid gap-4">
            <Field label={tr('Code')} error={bad}>{(a) => <Input {...a} autoFocus value={code} onChange={(x) => { setCode(x.target.value.replace(/\D/g, '')); setBad('') }} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="num h-14 text-center text-2xl tracking-[.5em]" />}</Field>
            <Button type="submit" size="lg" busy={verify.isPending}>{tr('Create account')}</Button><Button look="plain" onClick={() => setSent(undefined)}>{tr('Change my details')}</Button>
          </form>
        </motion.div>
      )}
    </Split>
  )
}
