import { expect, test } from '@playwright/test'
import { as, toast } from './help'

// Runs after all the others, because accepting a plan gives every waiting booking a time
test('a phone call becomes a request, a booking, and a place on the board', async ({ page }) => {
  const errors = await as(page, 'staff')
  await page.goto('/app/requests')
  await page.getByRole('button', { name: 'Add a request' }).click()
  await page.getByLabel('Mobile number').fill('6000000050')
  await page.getByLabel('What did they say?').fill('kal 5 acre ke liye seed drill chahiye gehu ke liye')
  await page.getByRole('button', { name: 'Save request' }).click()
  const row = page.getByRole('listitem').filter({ hasText: '6000000050' }).filter({ hasText: 'kal 5 acre' })
  await expect(row.getByText('Seed drill', { exact: true })).toBeVisible()
  await expect(row.getByText('5 acre', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: 'Book' }).click()
  const box = page.getByRole('dialog')
  await expect(box.getByLabel('Machine')).toHaveValue('seed_drill')
  await box.getByLabel('Field', { exact: true }).selectOption({ index: 1 })
  await box.getByLabel('Crop').selectOption('Wheat')
  await box.getByRole('button', { name: 'Book and send ticket' }).click()
  await toast(page, /Booked. Ticket \d+/)

  await page.goto('/app/schedule')
  await page.getByRole('button', { name: /^Plan \d+ waiting/ }).click()
  await expect(page.getByText('Nothing is saved until you accept it.')).toBeVisible()
  await page.getByRole('button', { name: 'Accept and tell farmers' }).click()
  await toast(page, /jobs are on the board/)
  expect(errors).toEqual([])
})
