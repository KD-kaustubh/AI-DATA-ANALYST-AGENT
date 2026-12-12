import { expect, test } from '@playwright/test'

// Runs against the real stack: `npm run dev` on :5173 and the API on :8000
// with a working model provider. Spends a few model calls, so it only runs
// with LIVE_E2E=1 (npm run e2e:live).
test.skip(!process.env.LIVE_E2E, 'set LIVE_E2E=1 to run against the real API')
test.use({ baseURL: process.env.APP_URL ?? 'http://localhost:5173' })
test.setTimeout(240_000)

test('answers, charts and follows up on the sample data', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Use sample sales data' }).click({ timeout: 90_000 })
  await expect(page.getByRole('heading', { name: 'sample-sales.csv', exact: true })).toBeVisible()

  const ask = async (question: string) => {
    await page.getByRole('textbox', { name: 'Question' }).fill(question)
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    const article = page.getByRole('article', { name: `Answer to: ${question}` })
    // Done once the composer accepts a new question again.
    await expect(article).toBeVisible()
    await expect(page.getByText(/Choosing which calculation|Deciding the next step/)).toHaveCount(0, { timeout: 90_000 })
    return article
  }

  const first = await ask('Average revenue by region')
  await expect(first.getByRole('button', { name: /How I got this/ })).toBeVisible()
  await expect(first.getByText(/Figures verified|not found in the computed results/)).toBeVisible()
  await expect(first.locator('[data-figure]').first()).toBeVisible()

  const chart = await ask('Plot total revenue by region as a bar chart')
  const image = chart.getByRole('img')
  await expect(image).toBeVisible()
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100)

  // A follow-up that leans on the chart before it.
  const followUp = await ask('Which region has the lowest total revenue in that chart?')
  await expect(followUp).toContainText('South')
})
