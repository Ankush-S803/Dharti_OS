import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'

/** The ready-made accounts. Their password is written in backend/.env.example. */
export const PASSWORD = readFileSync(join(import.meta.dirname, '..', '..', 'backend', '.env.example'), 'utf8').match(/^SEED_PASSWORD=(.+)$/m)![1].trim()
export const LOGIN = { owner: 'OWN001', staff: 'OFF002', operator: 'OPR003', mechanic: 'MEC004', farmer: 'FRM005' }

/** Sign in as this kind of person, and fail the test on any browser error. */
export async function as(page: Page, role?: 'owner' | 'staff' | 'operator' | 'mechanic' | 'farmer', lang = 'en') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/openfreemap|ERR_INTERNET|ERR_NETWORK|WebGL|Failed to load resource/.test(m.text())) errors.push(m.text()) })
  page.on('response', (r) => { if (r.status() >= 500 || (r.status() === 404 && r.url().includes('127.0.0.1'))) errors.push(`${r.status()} ${r.url()}`) })
  await page.addInitScript((l) => { if (!localStorage.getItem('lang')) localStorage.setItem('lang', l) }, lang)
  if (role) expect((await page.request.post('/api/auth/login', { data: { login: LOGIN[role], password: PASSWORD } })).ok()).toBe(true)
  return errors
}
export const toast = (page: Page, text: string | RegExp) => expect(page.locator('[data-sonner-toast]').filter({ hasText: text }).first()).toBeVisible()
