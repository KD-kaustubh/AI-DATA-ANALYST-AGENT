// Drives the running app (vite on :5173, API on :8000) and saves screenshots.
// Usage: node scripts/screenshots.mjs [outDir]
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const out = process.argv[2] ?? 'e2e/screenshots'
mkdirSync(out, { recursive: true })
const url = process.env.APP_URL ?? 'http://localhost:5173'
const questions = (process.env.QUESTIONS ?? 'Average revenue by region|Show total revenue by month of order_date').split('|')

const browser = await chromium.launch()
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: 1 })
  await page.goto(url)
  await page.getByRole('button', { name: 'Use sample sales data' }).waitFor()
  await page.screenshot({ path: `${out}/${theme}-1-empty.png` })
  await page.getByRole('button', { name: 'Use sample sales data' }).click()
  await page.getByText(/^1,000 rows, \d+ columns$/).waitFor()
  await page.screenshot({ path: `${out}/${theme}-2-loaded.png` })
  for (const [index, question] of questions.entries()) {
    await page.getByRole('textbox', { name: 'Question' }).fill(question)
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    await page.locator('article').nth(index).waitFor()
    await page.getByText(/Choosing which calculation|Deciding the next step/).waitFor({ state: 'detached', timeout: 150_000 })
  }
  const figure = page.locator('[data-figure]').first()
  if (await figure.count()) await figure.hover()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${theme}-3-answers.png`, fullPage: false })
  await page.close()
}

const tablet = await browser.newPage({ viewport: { width: 900, height: 1000 } })
await tablet.goto(url)
await tablet.getByRole('button', { name: 'Use sample sales data' }).click()
await tablet.getByText(/^1,000 rows, \d+ columns$/).waitFor()
await tablet.screenshot({ path: `${out}/tablet-1-loaded.png` })
await tablet.getByRole('button', { name: 'Data', exact: true }).click()
await tablet.waitForTimeout(400)
await tablet.screenshot({ path: `${out}/tablet-2-data.png` })
await tablet.close()

const phone = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 })
await phone.goto(url)
await phone.getByRole('button', { name: 'Use sample sales data' }).click()
await phone.getByText(/^1,000 rows, \d+ columns$/).waitFor()
await phone.screenshot({ path: `${out}/mobile-1-loaded.png` })
await phone.getByRole('button', { name: 'Data', exact: true }).click()
await phone.waitForTimeout(400)
await phone.screenshot({ path: `${out}/mobile-2-data.png` })
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
console.log('mobile horizontal overflow px:', overflow)
await browser.close()
console.log('saved to', out)
