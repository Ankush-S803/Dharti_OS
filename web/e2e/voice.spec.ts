import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { as, toast } from './help'

const NOTE = join(import.meta.dirname, '..', '..', 'backend', 'tests', 'voice', 'hindi.ogg')

test('a saved voice note becomes words by itself and plays', async ({ page }) => {
  const errors = await as(page, 'staff')
  await page.goto('/app/requests')
  await page.getByRole('button', { name: 'Add a request' }).click()
  const box = page.getByRole('dialog')
  await box.locator('input[type=file]').setInputFiles(NOTE)
  await expect(box.getByRole('button', { name: 'Play the voice note' })).toBeVisible()
  await box.getByRole('button', { name: 'Remove' }).click()
  await box.locator('input[type=file]').setInputFiles(NOTE)
  await box.getByLabel('Mobile number').fill('9876500301')
  await box.getByRole('button', { name: 'Save request' }).click()
  await toast(page, 'Saved. The words will appear in a moment.')
  const row = page.getByRole('listitem').filter({ hasText: '9876500301' })
  await expect(row).toContainText('घोषणा का स्वागत किया', { timeout: 20_000 })
  await row.getByRole('button', { name: 'Play the voice note' }).click()
  await expect(row.getByRole('button', { name: 'Stop the voice note' })).toBeVisible()
  await expect(row.getByRole('button', { name: 'Play the voice note' })).toBeVisible({ timeout: 15_000 })
  expect(errors).toEqual([])
})

test('a wrong file is refused in plain words', async ({ page }) => {
  await as(page, 'staff')
  await page.goto('/app/requests')
  await page.getByRole('button', { name: 'Add a request' }).click()
  const box = page.getByRole('dialog')
  await box.locator('input[type=file]').setInputFiles({ name: 'x.ogg', mimeType: 'audio/ogg', buffer: Buffer.from('not a sound') })
  await box.getByLabel('Mobile number').fill('9876500302')
  await box.getByRole('button', { name: 'Save request' }).click()
  await toast(page, 'The voice note could not be opened.')
})

test('recording with the microphone', async ({ page, context }) => {
  // The browser's test microphone makes beeps, so there are no words, but the whole path from the microphone to the server is real
  await context.grantPermissions(['microphone'])
  const errors = await as(page, 'staff')
  await page.goto('/app/requests')
  await page.getByRole('button', { name: 'Add a request' }).click()
  const box = page.getByRole('dialog')
  await box.getByRole('button', { name: 'Record a voice note' }).click()
  await page.waitForTimeout(1800)
  await box.getByRole('button', { name: 'Stop' }).click()
  await expect(box.getByRole('button', { name: 'Play the voice note' })).toBeVisible()
  await box.getByLabel('Mobile number').fill('9876500303')
  await box.getByRole('button', { name: 'Save request' }).click()
  const row = page.getByRole('listitem').filter({ hasText: '9876500303' })
  await expect(row.getByRole('button', { name: 'Play the voice note' })).toBeVisible()
  await expect(row.getByText('Listening to the voice note…')).toHaveCount(0, { timeout: 20_000 })
  expect(errors).toEqual([])
})

test('iPhone steps are shown on an iPhone', async ({ browser }) => {
  const page = await (await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 } })).newPage()
  await as(page, undefined)
  await page.goto('http://127.0.0.1:' + (process.env.E2E_PORT ?? '8010') + '/phone')
  await expect(page.getByText('Add to Home Screen')).toBeVisible()
  await expect(page.getByText('Download the app', { exact: true })).toHaveCount(0)
})
