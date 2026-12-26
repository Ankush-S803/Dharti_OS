import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { as } from './help'

const OFFICE = ['requests', 'bookings', 'schedule', 'map', 'rain', 'farmers', 'farmers/1', 'machines', 'tools', 'workshop', 'bills', 'bills/3', 'messages', 'phone'].map((p) => `/app/${p}`)
const PAGES = { visitor: ['/', '/login', '/signup', '/queue', '/phone', '/connect'], owner: ['/app', '/app/money', '/app/team', ...OFFICE], farmer: ['/my', '/my?tab=bills', '/my?tab=phone'], operator: ['/operator', '/operator?tab=phone'], mechanic: ['/app/workshop', '/app/phone'] }

// Every page, light on a desktop and dark on a phone: no browser errors, nothing wider than the screen, readable colours and labels
for (const [who, pages] of Object.entries(PAGES)) for (const url of pages) for (const [scheme, width] of [['light', 1360], ['dark', 390]] as const)
  test(`${who} ${url} ${scheme} ${width}px`, async ({ browser }) => {
    const c = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 850 }, reducedMotion: 'reduce' }), page = await c.newPage()
    const errors = await as(page, who === 'visitor' ? undefined : who as 'owner')
    await page.goto(url)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await expect(page.locator('.skeleton')).toHaveCount(0)
    await page.waitForTimeout(700)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'wider than the screen').toBeLessThanOrEqual(0)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).exclude('.maplibregl-map').analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 4).map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([])
    expect(errors).toEqual([])
    await c.close()
  })

test('the landing menu stays on one line at every width, in both languages', async ({ page }) => {
  for (const lang of ['en', 'hi']) for (const width of [360, 768, 1024, 1280, 1366, 1536]) {
    await page.setViewportSize({ width, height: 720 })
    await page.goto('/'); await page.evaluate((l) => localStorage.setItem('lang', l), lang); await page.reload()
    const nav = page.locator('nav').first()
    await expect(nav).toBeVisible()
    const size = await nav.evaluate((n) => ({ high: n.getBoundingClientRect().height, spill: n.scrollWidth - n.clientWidth, page: document.documentElement.scrollWidth - innerWidth }))
    expect(size.high, `${lang} ${width}: height`).toBeLessThan(90)
    expect(Math.max(size.spill, size.page), `${lang} ${width}: too wide`).toBeLessThanOrEqual(0)
  }
})

test('the home page buttons stay clear of the tractor, and the top has only the account buttons', async ({ page }) => {
  await page.goto('/')
  const top = page.locator('nav').first()
  for (const gone of ['No double booking', 'How it works', 'Villages and rates', "Today's queue", 'Phone app']) await expect(top.getByText(gone)).toHaveCount(0)
  await page.waitForTimeout(4200)                                                    // the tractor has stopped and every seedling is up
  for (const width of [360, 768, 1366, 1920]) {
    await page.setViewportSize({ width, height: 760 })
    const row = await page.locator('svg[viewBox="0 0 1440 420"] > g').evaluateAll((g) => Math.max(...g.map((x) => x.getBoundingClientRect().bottom)))
    for (const name of ['Book a machine', "See today's queue"]) expect((await page.getByRole('button', { name }).boundingBox())!.y, `${width}: ${name}`).toBeGreaterThan(row + 20)
  }
})
