// The Android app. The screens are inside the phone, so it opens with no signal; only data comes from the office server.
import { App } from '@capacitor/app'
import { Capacitor, CapacitorHttp, registerPlugin, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core'

export const native = Capacitor.isNativePlatform()
/** Where bills and links live: this website, or the office address typed into the app. */
export const server = () => native ? localStorage.getItem('server') ?? '' : location.origin
export const token = () => localStorage.getItem('token')

/** "192.168.1.5" becomes "http://192.168.1.5:8000". A real domain stays on https. */
export function tidyAddress(text: string) {
  const t = text.trim().replace(/\/+$/, '')
  if (!t) return ''
  const bare = !/^https?:\/\//i.test(t), local = /^(https?:\/\/)?(localhost|\d+\.\d+\.\d+\.\d+)(:|$)/i.test(t)
  try {
    const u = new URL(bare ? `${local ? 'http' : 'https'}://${t}` : t)
    if (bare && local && !u.port) u.port = '8000'
    return u.origin
  } catch { return '' }
}

type Answer = { status: number; data: any; json: boolean }
export async function ask(url: string, method = 'GET', body?: unknown): Promise<Answer> {
  const t = token()
  const r = await CapacitorHttp.request({ url, method, data: body, connectTimeout: 8000, readTimeout: 30000,
    headers: { 'X-Dharti-App': '1', ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(t && { Authorization: `Bearer ${t}` }) } })
  return { status: r.status, data: r.data, json: typeof r.data === 'object' && r.data !== null }
}
/** Pictures and voice notes need the sign-in too, so the app fetches them itself. */
async function file(path: string) {
  const r = await CapacitorHttp.request({ url: server() + path, method: 'GET', responseType: 'blob', headers: { Authorization: `Bearer ${token()}` } })
  if (r.status !== 200) throw new Error('Not found.')
  return { data: String(r.data), type: String(Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '') }
}
export const picture = async (path: string) => `data:${/png/i.test(path) ? 'image/png' : 'image/jpeg'};base64,${(await file(path)).data}`
export const sound = async (path: string) => { const f = await file(path); return `data:${f.type || 'audio/ogg'};base64,${f.data}` }

/** The office phone's missed calls (android/app/src/main/java/in/dharti/app/MissedCalls.java). */
export type CallState = { on: boolean; waiting: number; sentAt: number; problem: string }
const Calls = registerPlugin<{ state(): Promise<CallState>; start(o: { server: string; token: string }): Promise<CallState>; stop(): Promise<CallState> }>('MissedCalls')
export const missedCalls = { state: () => Calls.state(), stop: () => Calls.stop(), start: () => Calls.start({ server: server(), token: token() ?? '' }) }

export function forget() { ['token', 'me'].forEach((k) => localStorage.removeItem(k)); if (native) missedCalls.stop().catch(() => {}) }
export async function connect(address: string) {
  const r = await ask(`${address}/api/public/start`).catch(() => null)
  if (r?.status !== 200 || !Array.isArray(r.data?.villages)) return false
  if (address !== server()) forget()
  localStorage.setItem('server', address)
  return true
}

/** dharti://connect?server=http://192.168.1.5:8000 only fills in the address. The person still presses Connect. */
const linkPage = (url: string) => { try { const u = new URL(url); return u.host === 'connect' ? `/connect?server=${encodeURIComponent(u.searchParams.get('server') ?? '')}` : null } catch { return null } }

export function startNative(go: (path: string) => void) {
  if (!native) return
  const root = document.documentElement
  root.classList.add('phone-app')
  const bars = () => {
    SystemBars.setStyle({ style: SystemBarsStyle.Dark, bar: SystemBarType.StatusBar })
    SystemBars.setStyle({ style: root.classList.contains('dark') ? SystemBarsStyle.Dark : SystemBarsStyle.Light, bar: SystemBarType.NavigationBar })
  }
  bars()
  new MutationObserver(bars).observe(root, { attributeFilter: ['class'] })
  App.addListener('appUrlOpen', ({ url }) => { const p = linkPage(url); if (p) go(p) })
  App.addListener('backButton', ({ canGoBack }) => {
    const open = document.querySelector('[role=dialog]')
    if (open) open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    else if (canGoBack && !['/connect', '/login', '/my', '/operator', '/app'].includes(location.pathname)) history.back()
    else App.minimizeApp()
  })
}
