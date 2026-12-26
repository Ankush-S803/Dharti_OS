// Who is signed in, and live updates from the server.
import { queryOptions, useQuery } from '@tanstack/react-query'
import { defaultParseSearch } from '@tanstack/react-router'
import { useEffect } from 'react'
import { api, ApiError, queryClient } from './api'
import { forget, native } from './native'

export type Role = 'owner' | 'staff' | 'operator' | 'mechanic' | 'farmer'
export type Me = { token?: string; id: number; login_id: string; name: string; phone: string; role: Role; farmer_id: number | null }

export const meQuery = queryOptions({
  queryKey: ['me'], staleTime: 60_000,
  queryFn: async (): Promise<Me | null> => {
    try {
      const me = await api<Me>('/auth/me')
      localStorage.setItem('me', JSON.stringify(me))
      return me
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { forget(); return null }
      const saved = localStorage.getItem('me')          // no signal in the field: keep the operator signed in on this phone
      if (e instanceof ApiError && e.status === 0 && saved) return JSON.parse(saved)
      throw e
    }
  },
})
export const useMe = () => useQuery(meQuery).data ?? null
export const home = (role: Role) => ({ owner: '/app', staff: '/app/requests', mechanic: '/app/workshop', operator: '/operator', farmer: '/my' })[role]

/** Where a person goes after signing in: the page they asked for, if it is on this site, or their own page. */
export function after(me: Me, next?: unknown): any {
  const u = typeof next === 'string' && /^\/(?![/\\])/.test(next) ? new URL(next, location.origin) : null
  return u && u.origin === location.origin && !/^\/(login|signup)\b/.test(u.pathname) ? { to: u.pathname, search: defaultParseSearch(u.search) } : { to: home(me.role) }
}
/** The landing page's "Book a machine": the form itself for a farmer or the office, signing in first for a visitor. */
export const bookLink = (me: Me | null): any => !me ? { to: '/login', search: { next: '/my?book=1' } } : me.role === 'farmer' ? { to: '/my', search: { book: 1 } } : me.role === 'owner' || me.role === 'staff' ? { to: '/app/bookings', search: { book: 1 } } : { to: home(me.role) }
/** The phone app page opens inside each person's own pages, so the menu stays. */
export const phoneLink = (me: Me | null): any => !me ? { to: '/phone' } : me.role === 'farmer' ? { to: '/my', search: { tab: 'phone' } } : me.role === 'operator' ? { to: '/operator', search: { tab: 'phone' } } : { to: '/app/phone' }

export function signedIn({ token, ...me }: Me) {
  queryClient.clear()
  if (token) localStorage.setItem('token', token)           // only the Android app gets one; browsers use a cookie that scripts can't read
  localStorage.setItem('me', JSON.stringify(me))
  queryClient.setQueryData(['me'], me)
}
export async function signOut() {
  await api('/auth/logout', {}).catch(() => {})
  forget()
  queryClient.clear()
  location.href = '/login'
}

/** Refresh a screen the moment its data changes, on every open computer and phone. */
export function useLive(isPublic = false) {
  useEffect(() => {
    if (native) {                                          // the app asks every 15 seconds while it is open
      const t = setInterval(() => { if (!document.hidden) queryClient.invalidateQueries({ predicate: (q) => !['me', 'start', 'app'].includes(String(q.queryKey[0])) }) }, 15_000)
      return () => clearInterval(t)
    }
    const es = new EventSource(`/api/events${isPublic ? '?public=1' : ''}`)
    let lost = false
    es.onopen = () => { if (lost) queryClient.invalidateQueries(); lost = false }
    es.onerror = () => { lost = true }
    es.onmessage = (m) => {
      const topics: string[] = JSON.parse(m.data)
      const keys = new Set([...topics, 'todo', 'my'])
      if (keys.has('schedule')) keys.add('map').add('operator').add('availability')
      if (keys.has('machines')) keys.add('lookups')
      if (keys.has('bills')) keys.add('farmers').add('finance')
      if (keys.has('bookings')) keys.add('availability').add('map')
      queryClient.invalidateQueries({ predicate: (q) => keys.has(String(q.queryKey[0])) })
    }
    return () => es.close()
  }, [isPublic])
}
