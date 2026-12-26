import { expect, test } from '@playwright/test'
import { as, toast } from './help'

test('the database refuses to give one tractor to two farmers', async ({ page }) => {
  await as(page, 'owner')
  const get = async (u: string) => (await page.request.get(`/api${u}`)).json()
  const far = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10)
  const book = async (id: number) => {
    const farmer = await get(`/farmers/${id}`), r = await page.request.post('/api/bookings', { data: { farmer_id: id, field_id: farmer.fields[0].id, service: 'rotavator', crop: 'Wheat', wanted_on: far } })
    expect(r.status(), await r.text()).toBe(201)
    return (await r.json()).ticket_no as number
  }
  const one = await book(60), two = await book(61)
  for (const [ticket, refused] of [[one, false], [two, true]] as const) {
    await page.goto('/app/schedule')
    await page.getByRole('button', { name: 'Place by hand' }).click()
    const box = page.getByRole('dialog')
    await box.getByLabel('Booking').selectOption({ label: (await box.getByRole('option', { name: `Ticket ${ticket},` }).innerText()) })
    await box.getByLabel('Day').fill(far)
    await box.getByLabel('Tractor').selectOption({ index: 3 })
    await box.getByLabel('Operator').selectOption({ index: refused ? 5 : 4 })
    await box.getByRole('button', { name: 'Place it' }).click()
    if (refused) await expect(box.getByRole('alert')).toContainText(/busy|already|booked/i)
    else await toast(page, 'Placed on the board')
  }
})

test('part payment goes in the khata, and a double tap does not pay twice', async ({ page }) => {
  await as(page, 'staff')
  await page.goto('/app/bills')
  await page.getByRole('button', { name: /^Not paid/ }).click()
  await page.getByRole('row').filter({ hasText: /Not paid yet|Overdue/ }).nth(2).getByRole('link').click()
  await page.getByRole('button', { name: 'Receive payment' }).click()
  await page.getByLabel(/Amount received/).fill('9999999')
  await expect(page.getByText(/Only ₹.* is left/)).toBeVisible()
  await page.getByLabel(/Amount received/).fill('100')
  await page.getByRole('button', { name: 'Save payment' }).dblclick()
  await toast(page, '₹100 received')
  await expect(page.getByText('Cash')).toHaveCount(1)
})

test('a late sprayer is charged for the late days', async ({ page }) => {
  await as(page, 'staff')
  await page.goto('/app/tools')
  await page.getByRole('row', { name: /Sprayer 1/ }).getByRole('button', { name: 'Take back' }).click()
  await expect(page.getByRole('dialog')).toContainText('with 4 late')
  await page.getByRole('button', { name: 'Take back and make the bill' }).click()
  await toast(page, /Bill DH.*Give back ₹1,000/)
  await page.getByRole('button', { name: 'Give out' }).first().click()
  await page.getByRole('dialog').getByRole('searchbox').or(page.getByRole('dialog').getByRole('textbox')).first().fill('Anil')
  await page.getByRole('dialog').getByRole('button', { name: /Anil/ }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Give out' }).click()
  await toast(page, /given out/)
})

test('a field drawn on the map gets its area from the database', async ({ page }) => {
  await as(page, 'staff')
  await page.goto('/app/farmers/70')
  await page.getByRole('button', { name: 'Draw on the map' }).click()
  const canvas = page.getByRole('dialog').locator('canvas')
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(1500)
  for (const [x, y] of [[200, 60], [330, 60], [330, 170], [200, 170]]) await canvas.click({ position: { x, y } })
  await expect(page.getByText(/^About [\d.]+ acres/)).toBeVisible()
  await page.getByLabel('Field name').fill('Naya khet')
  await page.getByRole('button', { name: 'Save field' }).click()
  await toast(page, /Saved: [\d.]+ acres/)
  await expect(page.getByText('measured on the map')).toBeVisible()
})

test('leave and hand placing open on the day the board shows', async ({ page }) => {
  await as(page, 'owner')
  await page.goto('/app/schedule')
  const day = page.getByLabel('Day', { exact: true }), box = page.getByRole('dialog'), today = await day.inputValue()
  const opens = async (button: string, field: string, date: string) => {
    await page.getByRole('button', { name: button }).click()
    await expect(box.getByLabel(field, { exact: true })).toHaveValue(date)
    await box.getByRole('button', { name: 'Close' }).click()
    await expect(box).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(day).not.toHaveValue(today)
  const next = await day.inputValue()
  await opens('Place by hand', 'Day', next)
  await opens('Add leave', 'From', next)
  await opens('Add leave', 'To', next)
  for (const _ of [1, 2]) await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(day).not.toHaveValue(next)
  await opens('Place by hand', 'Day', today)       // a day that has passed cannot be booked
  await opens('Add leave', 'From', today)
})
