// Records a short demo of the running app (vite on :5173, API on :8000) for the README GIF.
// Usage: node scripts/demo-video.mjs [outDir]  ->  <outDir>/*.webm
import { chromium } from '@playwright/test'

const out = process.argv[2] ?? 'e2e/video'
const url = process.env.APP_URL ?? 'http://localhost:5173'
const size = { width: 1280, height: 800 }

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: size, colorScheme: 'light', recordVideo: { dir: out, size } })
const page = await context.newPage()
await page.goto(url)
await page.getByRole('button', { name: 'Which region brings in the most revenue?' }).waitFor()
await page.waitForTimeout(1200)
await page.getByRole('button', { name: 'Which region brings in the most revenue?' }).click()
await page.getByText(/Choosing which calculation|Deciding the next step/).waitFor({ state: 'detached', timeout: 150_000 })
await page.waitForTimeout(800)
await page.locator('[data-figure]').first().hover()
await page.waitForTimeout(1500)
await page.getByRole('textbox', { name: 'Question' }).pressSequentially('Plot total revenue by region as a bar chart', { delay: 25 })
await page.getByRole('button', { name: 'Ask', exact: true }).click()
await page.locator('article').nth(1).waitFor()
await page.getByText(/Choosing which calculation|Deciding the next step/).waitFor({ state: 'detached', timeout: 150_000 })
await page.locator('article').nth(1).locator('figure').scrollIntoViewIfNeeded()
await page.waitForTimeout(2500)
await context.close()
await browser.close()
console.log('saved to', out)
