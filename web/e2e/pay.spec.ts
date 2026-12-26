import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { as } from './help'

test('a farmer opens the bill link, a payment fails, then the bill is paid and the office sees it', async ({ page, browser }) => {
  const errors = await as(page), office = await browser.newContext(), desk = await office.newPage()
  await as(desk, 'staff')
  const { rows } = await (await desk.request.get('/api/bills?show=due')).json(), bill = await (await desk.request.get(`/api/bills/${rows.find((b: any) => b.left > 100).id}`)).json()
  await page.goto(`/bill/${bill.token}`)
  await expect(page.getByRole('heading', { name: 'Pay this bill' })).toBeVisible()
  await expect(page.getByLabel('UPI QR code with the amount filled in')).toBeVisible()

  await page.getByRole('button', { name: 'Pay only a part' }).click()
  await page.getByLabel('Amount to pay').fill('99999999')
  await expect(page.getByRole('alert')).toContainText('Enter an amount from ₹1')
  await page.getByLabel('Amount to pay').fill('100')
  await page.getByRole('button', { name: 'Pay ₹100 online' }).click()
  await expect(page.getByText('No real money moves')).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.getByRole('button', { name: 'Show me a failed payment' }).click()
  await page.getByRole('button', { name: 'Back to the bill' }).click()
  await expect(page.getByText('The payment did not go through')).toBeVisible()

  await page.getByRole('button', { name: /Pay ₹.* online/ }).click()
  await page.getByRole('button', { name: 'Pay for practice' }).click()
  await expect(page.getByRole('heading', { name: /received/ })).toBeVisible()
  await page.getByRole('button', { name: 'Back to the bill' }).click()
  await expect(page.getByRole('heading', { name: 'This bill is paid' })).toBeVisible()
  await expect(page.getByText('Paid online')).toBeVisible()
  await desk.goto(`/app/bills/${bill.id}`)
  await expect(desk.getByText('Paid online')).toBeVisible()
  expect(errors).toEqual([])
  await office.close()
})

test('the phone app page shows a QR code for the shared address', async ({ page }) => {
  await as(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Phone app' }).first().click()
  await expect(page.getByText('192.168.1.5:8000')).toBeVisible()
  await expect(page.getByLabel('QR code that opens this page on a phone')).toBeVisible()
})
