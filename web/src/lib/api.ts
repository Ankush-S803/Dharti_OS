// Talking to the backend, and showing money and dates the Indian way.
import { QueryCache, QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ask, native, server } from './native'
import { isHindi, say, tr } from './tr'

export class ApiError extends Error {
  constructor(public status: number, message: string, public field?: string | null) { super(message) }
}

export async function api<T = any>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  if (native) return fromApp(path, method, body)
  let r: Response
  try {
    r = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.')
  }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null
  if (!r.ok) throw new ApiError(r.status, typeof data?.detail === 'string' ? data.detail : 'The server is not answering. Try again in a minute.', data?.field)
  return data as T
}
async function fromApp(path: string, method: string, body?: unknown) {
  const r = await ask(`${server()}/api${path}`, method, body).catch(() => { throw new ApiError(0, 'No connection. Check your internet and try again.') })
  if (r.status < 200 || r.status >= 300) throw new ApiError(r.status, r.json && typeof r.data.detail === 'string' ? r.data.detail : 'The server is not answering. Try again in a minute.', r.json ? r.data.field : null)
  return r.json ? r.data : null
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e, q) => {                    // the sign-in ended while a page was open: ask again, then come back here
    if (e instanceof ApiError && e.status === 401 && q.queryKey[0] !== 'me' && !location.pathname.startsWith('/login')) { queryClient.setQueryData(['me'], null); location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`) }
  } }),
  defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), refetchOnWindowFocus: true } },
})

export const showError = (e: unknown) => { toast.error(say(e instanceof Error ? e.message : 'Something went wrong. Try again.')) }

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = (v: number | string) => { const n = Number(v); return `${n < 0 ? '−' : ''}₹${(Number.isInteger(n) ? inr : inr2).format(Math.abs(n))}` }
export const shortMoney = (v: number) => {
  const a = Math.abs(v), s = `${v < 0 ? '−' : ''}₹`, hi = isHindi()
  return a >= 1e7 ? `${s}${(a / 1e7).toFixed(1)}${hi ? ' करोड़' : 'Cr'}` : a >= 1e5 ? `${s}${(a / 1e5).toFixed(1)}${hi ? ' लाख' : 'L'}` : a >= 1e3 ? `${s}${Math.round(a / 1e3)}${hi ? ' हज़ार' : 'k'}` : `${s}${Math.round(a)}`
}
export const num = (v: number | string, d = 2) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: d })

const TZ = 'Asia/Kolkata'
const locale = () => isHindi() ? 'hi-IN' : 'en-IN'
const asDate = (d: string | Date) => typeof d === 'string' && d.length === 10 ? new Date(`${d}T00:00:00+05:30`) : new Date(d)
export const day = (d: string | Date, year = false) => asDate(d).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: TZ, ...(year && { year: 'numeric' }) })
export const month = (y: number, m: number, long = false) => new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(locale(), { month: long ? 'long' : 'short', timeZone: 'UTC' })
export const weekday = (d: string | Date) => asDate(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ })
export const clock = (d: string | Date) => asDate(d).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', timeZone: TZ }).replace(/\b(am|pm)\b/i, (m) => m.toLowerCase())
export const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000)
  return m < 1 ? tr('just now') : m < 60 ? tr('{0} min ago', m) : m < 1440 ? tr('{0} h ago', Math.floor(m / 60)) : day(d)
}
export const isoDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ })
export const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00+05:30`); d.setUTCDate(d.getUTCDate() + n); return isoDay(d) }
export const newId = () => (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')).replaceAll('-', '')
