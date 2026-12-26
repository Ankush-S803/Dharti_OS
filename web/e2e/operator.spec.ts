import { expect, test } from '@playwright/test'
import { as } from './help'

test('a whole job is done with no signal, then sent, then billed', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }), page = await phone.newPage()
  const errors = await as(page, 'operator')
  await page.goto('/operator')
  await expect(page.getByText('All sent')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()

  await phone.setOffline(true)
  await page.reload()                                              // the app itself opens with no signal
  await expect(page.getByText('No signal. Your work is saved on this phone.')).toBeVisible()
  const first = page.getByRole('listitem').getByRole('button').first(), acres = Number((await first.innerText()).match(/([\d.]+) acres/)![1])
  await first.click()
  const start = Number(await page.getByLabel('Meter reading at start').inputValue())
  await page.getByLabel('Meter reading at start').fill(String(start - 5))
  await page.getByRole('button', { name: 'Start job' }).click()
  await expect(page.getByText(/can't be lower/)).toBeVisible()
  await page.getByLabel('Meter reading at start').fill(String(start))
  await page.getByRole('button', { name: 'Start job' }).click()
  await page.getByRole('button', { name: 'Record a stop' }).click()
  await page.getByRole('button', { name: 'Stuck in mud' }).click()
  await page.getByLabel('How many minutes?').fill('40')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByLabel('Meter reading at the end').fill((start + 2.5).toFixed(1))
  await page.getByRole('button', { name: 'Finish job' }).click()
  const pad = page.locator('canvas'), box = (await pad.boundingBox())!
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Ask the farmer to sign')).toBeVisible()
  await pad.scrollIntoViewIfNeeded()
  const b = (await pad.boundingBox()) ?? box
  await page.mouse.move(b.x + 40, b.y + 90); await page.mouse.down(); await page.mouse.move(b.x + 120, b.y + 40, { steps: 6 }); await page.mouse.move(b.x + 220, b.y + 110, { steps: 6 }); await page.mouse.up()
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Signed and billed')).toBeVisible()
  const shown = await page.locator('p', { hasText: /^₹/ }).last().innerText()
  await page.reload()                                              // nothing is lost if the phone restarts
  await expect(page.getByRole('status')).toContainText('4')

  await phone.setOffline(false)
  await expect(page.getByText('All sent')).toBeVisible({ timeout: 25_000 })
  expect(errors).toEqual([])

  const office = await browser.newContext(), desk = await office.newPage()
  await as(desk, 'staff')
  await desk.goto('/app/bills')
  await desk.getByRole('row').nth(1).getByRole('link').click()
  await expect(desk.getByText('Stuck in mud, 40 min. Not billed to the farmer.')).toBeVisible()
  await expect(desk.getByAltText(/Signature of/)).toBeVisible()
  await expect(desk.getByText(shown).first()).toBeVisible()        // the phone and the office agree to the paisa
  expect(shown).toBe(`₹${(Math.round(acres * 900 * 100) / 100).toLocaleString('en-IN')}`)      // everyone pays the same rate, also a farmer in a group
})
