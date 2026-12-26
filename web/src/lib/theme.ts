import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'system' | 'dark'
const listeners = new Set<() => void>()
const media = matchMedia('(prefers-color-scheme: dark)')
const read = () => (localStorage.getItem('theme') as Theme) || 'system'

function paint() {
  const t = read()
  document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && media.matches))
  listeners.forEach((f) => f())
}
media.addEventListener('change', paint)

export function setTheme(t: Theme) {
  localStorage.setItem('theme', t)
  paint()
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const useTheme = () => useSyncExternalStore(subscribe, read)
export const useDark = () => useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'))
