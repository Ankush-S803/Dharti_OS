import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { as } from './help'

// The Hindi site must be Hindi everywhere: no screen may show an English word that is not a name or a brand.
const src = join(import.meta.dirname, '..', 'src'), hi = JSON.parse(readFileSync(join(src, 'lib', 'hi.json'), 'utf8')) as Record<'screens' | 'words' | 'server', Record<string, string>>
const SAME = /^(Dharti OS|WhatsApp|CSV|\.\\start\.ps1 -Share|\{0\} MB)$/
const BRANDS = /\b((OWN|OFF|OPR|MEC|FRM)\d+|Ghar wala khet|Dharti OS|alt\+T|WhatsApp|UPI|QR|GST|SAC|EMI|SMS|Android|iPhone|Safari|Chrome|PhonePe|Google( Pay)?|Paytm|Open-Meteo|OpenFreeMap|OpenMapTiles|OpenStreetMap|MapLibre|OS|FPO|CSV|MB|JPG|PNG|WebP|Wi-Fi|English|DH|V|pm|am|PM|AM|Mahindra|Swaraj|John Deere|Sonalika|Eicher|New Holland|start|setup|ps1|Share|build-app|Razorpay|Exotel|https?|Vosk)\b/g

test('every text on the screens has its Hindi', () => {
  const missing: string[] = [], files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(join(d, f.name)) : /\.tsx?$/.test(f.name) ? [join(d, f.name)] : [])
  for (const f of files(src)) for (const [, raw] of readFileSync(f, 'utf8').matchAll(/\btrx?\('((?:\\.|[^'\\])*)'/g)) { const k = raw.replace(/\\(.)/g, '$1'); if (!f.endsWith('tr.ts') && !SAME.test(k) && !hi.screens[k] && !hi.words[k] && !hi.server[k]) missing.push(k) }
  expect(missing).toEqual([])
})

/** English words still on the page. Names of people come from the server's own answers, so they are allowed. */
async function english(page: Page, names: Set<string>) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(page.locator('.skeleton')).toHaveCount(0)
  await page.waitForTimeout(400)
  await Promise.all(reading.get(page) ?? [])                       // names must be known before looking for English
  const texts = await page.evaluate(() => {
    const out = new Set<string>(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) { const p = walk.currentNode.parentElement!; if (!p.closest('script,style,noscript,.maplibregl-canvas-container canvas,.maplibregl-ctrl,[lang=en]') && p.getClientRects().length) out.add(walk.currentNode.textContent!.trim()) }
    document.querySelectorAll('[aria-label],[placeholder],[title],[alt]').forEach((e) => { if (!e.closest('.maplibregl-ctrl,.maplibregl-map')) for (const a of ['aria-label', 'placeholder', 'title', 'alt']) if (e.getAttribute(a)) out.add(e.getAttribute(a)!) })
    return [...out]
  })
  const people = [...names].sort((a, b) => b.length - a.length)
  return texts.filter((t) => { let left = t.replace(BRANDS, ''); if (/[A-Za-z]{2}/.test(left)) for (const n of people) left = left.replaceAll(n, ''); return /[A-Za-z]{2}/.test(left) })
}
const reading = new WeakMap<Page, Promise<unknown>[]>()
function people(page: Page) {
  const waiting: Promise<unknown>[] = [], names = new Set<string>(), add = (n: string) => { names.add(n); if (n.length < 40) names.add(n.split(' ')[0]) }, look = (v: any) => { if (!v || typeof v !== 'object') return; if (typeof v.name === 'string' && (v.phone || v.kind === 'operator' || v.role || v.ticket_no || v.khata || v.hours !== undefined)) add(v.name); for (const [k, x] of Object.entries(v)) { if (typeof x === 'string' && /^(farmer|who|leader|operator|signed_by|farmer_name|confirmed_by|booked_by|to|text|raw|body|address)$/.test(k)) add(x); else look(x) } }
  reading.set(page, waiting)
  page.on('response', (r) => { if (r.url().includes('/api/') && r.headers()['content-type']?.includes('json')) waiting.push(r.json().then(look, () => null)) })
  return names
}

const PAGES = { '': ['/', '/login', '/signup', '/queue', '/phone', '/nowhere'], owner: ['/app', '/app/requests', '/app/bookings', '/app/schedule', '/app/map', '/app/rain', '/app/farmers', '/app/farmers/1', '/app/machines', '/app/phone', '/app/tools', '/app/workshop', '/app/bills', '/app/money', '/app/messages', '/app/team'], farmer: ['/my', '/my?tab=khata', '/my?tab=phone'], operator: ['/operator', '/operator?tab=phone'] }
for (const [role, paths] of Object.entries(PAGES)) for (const path of paths) test(`no English left on ${path}${role && ` as ${role}`}`, async ({ page }) => {
  const names = people(page), errors = await as(page, (role || undefined) as 'owner', 'hi')
  await page.goto(path)
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  expect(await english(page, names)).toEqual([])
  expect(errors).toEqual([])
})

test('no English left in the booking forms', async ({ page }) => {
  const names = people(page), left: Record<string, string[]> = {}
  await as(page, 'owner', 'hi')
  const form = async (path: string, button: string, inside?: string) => { await page.goto(path); await page.getByRole('button', { name: button, exact: true }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); if (inside) await page.getByRole('dialog').getByRole('button', { name: inside, exact: true }).click(); const e = await english(page, names); if (e.length) left[`${path} ${button}`] = e; await page.keyboard.press('Escape') }
  await form('/app/bookings', 'नई बुकिंग'); await form('/app/bookings', 'नई बुकिंग', 'नया किसान'); await form('/app/bookings', 'समूह के लिए बुक करें'); await form('/app/bookings', 'आगे करें'); await form('/app/bookings', 'रद्द करें')
  expect(left).toEqual({})
})

test('no English left in the request and machine forms', async ({ page }) => {
  const names = people(page), left: Record<string, string[]> = {}
  await as(page, 'owner', 'hi')
  const form = async (path: string, button: string, inside?: string) => { await page.goto(path); await page.getByRole('button', { name: button, exact: true }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); if (inside) await page.getByRole('dialog').getByRole('button', { name: inside, exact: true }).click(); const e = await english(page, names); if (e.length) left[`${path} ${button}`] = e; await page.keyboard.press('Escape') }
  await form('/app/requests', 'मांग जोड़ें'); await form('/app/requests', 'मशीन खाली नहीं'); await form('/app/machines', 'मशीन जोड़ें'); await form('/app/machines', 'नई तरह की मशीन'); await form('/app/tools', 'औज़ार जोड़ें'); await form('/app/workshop', 'नया पुर्ज़ा'); await form('/app/money', 'कर्ज़ जोड़ें');
  expect(left).toEqual({})
})

test('no English left in the other forms', async ({ page }) => {
  const names = people(page), left: Record<string, string[]> = {}
  await as(page, 'owner', 'hi')
  const form = async (path: string, button: string, inside?: string) => { await page.goto(path); await page.getByRole('button', { name: button, exact: true }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); if (inside) await page.getByRole('dialog').getByRole('button', { name: inside, exact: true }).click(); const e = await english(page, names); if (e.length) left[`${path} ${button}`] = e; await page.keyboard.press('Escape') }
  await form('/app/money', 'सब्सिडी दावा जोड़ें'); await form('/app/farmers', 'नया समूह'); await form('/app', 'मेरा लॉगिन'); await form('/app/schedule', 'छुट्टी जोड़ें'); await form('/app/schedule', 'हाथ से रखें'); await form('/app/farmers', 'किसान जोड़ें'); await form('/app/farmers/1', 'बदलें'); await form('/app/farmers/1', 'नाप लिखें')
  expect(left).toEqual({})
})

test('no English left in the workshop forms and on a bill', async ({ page }) => {
  const names = people(page), left: Record<string, string[]> = {}
  await as(page, 'owner', 'hi')
  const form = async (path: string, button: string, inside?: string) => { await page.goto(path); await page.getByRole('button', { name: button, exact: true }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); if (inside) await page.getByRole('dialog').getByRole('button', { name: inside, exact: true }).click(); const e = await english(page, names); if (e.length) left[`${path} ${button}`] = e; await page.keyboard.press('Escape') }
  const spare = (await (await page.request.get('/api/machines')).json()).machines.find((m: any) => m.kind === 'straw_reaper' && !m.jobs_ahead), broken = await page.request.post('/api/breakdowns', { data: { resource_id: spare.id, note: 'ब्लेड टूट गया' } })
  expect(broken.status()).toBe(201)
  await form('/app/tools', 'दें'); await form('/app/tools', 'वापस लें'); await form('/app/workshop', 'खराबी लिखें'); await form('/app/workshop', 'ठीक हो गई लिखें'); await form('/app/team', 'व्यक्ति जोड़ें')
  const bill = (await (await page.request.get('/api/bills?show=due')).json()).rows[0]
  await form(`/app/bills/${bill.id}`, 'भुगतान लिखें')
  await page.goto(`/bill/${(await (await page.request.get(`/api/bills/${bill.id}`)).json()).token}`)
  const e = await english(page, names); if (e.length) left.bill = e
  expect(left).toEqual({})
})
