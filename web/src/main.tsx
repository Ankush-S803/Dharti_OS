import { QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect, RouterProvider } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { useTranslation } from 'react-i18next'
import { usualLanguage } from './lib/i18n'
import './styles.css'
import { queryClient } from './lib/api'
import { native, server, startNative } from './lib/native'
import { lookupsQuery } from './lib/use'
import { after, home, meQuery, type Role } from './lib/session'
import { Lost, Oops, Wait } from './pages/Lost'

const root = createRootRoute({
  component: () => <Outlet key={useTranslation().i18n.language} />, notFoundComponent: Lost,      // every page is drawn again when the language changes
  beforeLoad: ({ preload, location: { pathname } }) => {                // the app opens at your own page, and first asks which office it belongs to
    if (native && !server() && pathname !== '/connect') throw redirect({ to: '/connect' })
    if (native && pathname === '/') throw redirect({ to: '/start' })
    if (!preload) usualLanguage(pathname)
  },
})

/** Sends people to the right place. The server checks every request again, so this is only for comfort. */
const only = (...roles: Role[]) => async ({ location }: { location: { href: string } }) => {
  const me = await queryClient.ensureQueryData({ ...meQuery, revalidateIfStale: true })
  if (!me) throw redirect({ to: '/login', search: { next: location.href } as never })
  if (!roles.includes(me.role)) throw redirect({ to: home(me.role) })
  if (me.role === 'owner' || me.role === 'staff') await queryClient.ensureQueryData(lookupsQuery).catch(() => null)       // names of machines the owner added
}
/** Someone who is signed in never sees the sign-in form again. The server is asked, because an old sign-in may have ended. */
const guest = async ({ search }: { search: any }) => {
  const me = await queryClient.fetchQuery({ ...meQuery, staleTime: 0 }).catch(() => null)
  if (me) throw redirect(after(me, search.next))
}
const door = (path: string, name: string) => createRoute({ getParentRoute: () => root, path, beforeLoad: guest, component: lazyRouteComponent(() => import('./pages/Auth') as Promise<any>, name) })
const page = (path: string, load: () => Promise<any>, name = 'default') => createRoute({ getParentRoute: () => root, path, component: lazyRouteComponent(load, name) })

const office = createRoute({ getParentRoute: () => root, id: 'office', beforeLoad: only('owner', 'staff', 'mechanic'), component: lazyRouteComponent(() => import('./office/Shell')) })
const desk = (path: string, load: () => Promise<any>, name: string, ...roles: Role[]) =>
  createRoute({ getParentRoute: () => office, path, beforeLoad: only(...(roles.length ? roles : ['owner', 'staff'] as Role[])), component: lazyRouteComponent(load, name) })

const routes = root.addChildren([
  page('/', () => import('./pages/Landing')),
  door('/login', 'Login'),
  door('/signup', 'SignUp'),
  page('/queue', () => import('./pages/Queue')),
  page('/bill/$token', () => import('./pages/PublicBill')),
  page('/pay/$id', () => import('./pages/Pay')),
  page('/phone', () => import('./pages/GetApp')),
  page('/connect', () => import('./pages/Connect')),
  createRoute({ getParentRoute: () => root, path: '/start', beforeLoad: async () => { const me = await queryClient.ensureQueryData(meQuery); throw redirect({ to: me ? home(me.role) : '/login' }) } }),
  createRoute({ getParentRoute: () => root, path: '/operator', beforeLoad: only('operator'), component: lazyRouteComponent(() => import('./operator/Operator')) }),
  createRoute({ getParentRoute: () => root, path: '/my', beforeLoad: only('farmer'), component: lazyRouteComponent(() => import('./farmer/My')) }),
  office.addChildren([
    desk('/app', () => import('./office/Dashboard'), 'default', 'owner'),
    desk('/app/requests', () => import('./office/Requests'), 'default'),
    desk('/app/bookings', () => import('./office/Bookings'), 'default'),
    desk('/app/schedule', () => import('./office/Schedule'), 'default'),
    desk('/app/map', () => import('./office/MapPage'), 'default'),
    desk('/app/rain', () => import('./office/Rain'), 'default'),
    desk('/app/farmers', () => import('./office/Farmers'), 'Farmers'),
    desk('/app/farmers/$id', () => import('./office/Farmers'), 'FarmerPage'),
    desk('/app/tools', () => import('./office/Tools'), 'default'),
    desk('/app/workshop', () => import('./office/Workshop'), 'default', 'owner', 'staff', 'mechanic'),
    desk('/app/bills', () => import('./office/Bills'), 'Bills'),
    desk('/app/bills/$id', () => import('./office/Bills'), 'BillPage'),
    desk('/app/money', () => import('./office/Money'), 'default', 'owner'),
    desk('/app/messages', () => import('./office/Messages'), 'default'),
    desk('/app/machines', () => import('./office/Machines'), 'default'),
    desk('/app/phone', () => import('./pages/GetApp'), 'Inside', 'owner', 'staff', 'mechanic'),
    desk('/app/team', () => import('./office/Team'), 'default', 'owner'),
  ]),
])

const router = createRouter({ routeTree: routes, defaultPreload: 'intent', scrollRestoration: true, defaultErrorComponent: Oops, defaultPendingComponent: Wait })
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

startNative((to) => router.navigate({ to: to as never }))

const Toasts = () => <Toaster containerAriaLabel={useTranslation().i18n.language === 'hi' ? 'सूचना' : 'Notifications'} position="top-center" toastOptions={{ style: { background: '#18221b', color: '#f3f8f2', border: '1px solid #33443a', fontFamily: 'var(--font-sans)', fontSize: 15 } }} />

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <RouterProvider router={router} />
        <Toasts />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
)
