import { expect, test, type Page } from '@playwright/test'
import { mockApi, replies } from './mock-api'

async function loadSample(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Use sample sales data' }).click()
  await expect(page.getByRole('heading', { name: 'sample-sales.csv', exact: true })).toBeVisible()
}

async function ask(page: Page, question: string) {
  await page.getByRole('textbox', { name: 'Question' }).fill(question)
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
}

test('shows the waking screen until the server answers', async ({ page }) => {
  // Two: dev StrictMode runs the health effect twice, so both first calls must fail.
  await mockApi(page, { healthFailures: 2 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Waking the analyst' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use sample sales data' })).toBeVisible({ timeout: 10_000 })
})

test('loads the sample data and describes its columns', async ({ page }) => {
  await mockApi(page)
  await loadSample(page)
  await expect(page.getByText('1,000 rows, 6 columns')).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Dataset details' })
  await expect(panel.getByRole('button', { name: /^region, categorical/ })).toBeVisible()
  await expect(panel.getByText('12 missing')).toBeVisible()
  await panel.getByRole('tab', { name: 'Preview' }).click()
  await expect(panel.getByRole('cell', { name: 'Office chair' })).toBeVisible()
})

test('a starter question on the landing page loads the sample and asks it', async ({ page }) => {
  const api = await mockApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Average discount by channel' }).click()
  await expect(page.getByRole('heading', { name: 'sample-sales.csv', exact: true })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Answer to: Average discount by channel' })).toBeVisible()
  expect(api.asked).toEqual(['Average discount by channel'])
})

test('suggests questions from the real columns, skipping ids and dates', async ({ page }) => {
  await mockApi(page)
  await loadSample(page)
  const chips = page.getByRole('group', { name: 'Suggested questions' })
  await expect(chips.getByRole('button', { name: 'Average units by region' })).toBeVisible()
  await expect(chips).not.toContainText('order_id')
})

test('a suggested question shows its steps, then a verified answer traced to its step', async ({ page }) => {
  await mockApi(page, { delayMs: 400 })
  await loadSample(page)
  await page.getByRole('group', { name: 'Suggested questions' }).getByRole('button').first().click()
  await expect(page.getByText('Choosing which calculation to run')).toBeVisible()

  await expect(page.getByText('Figures verified')).toBeVisible()
  const figure = page.locator('[data-figure="verified"]')
  await expect(figure).toHaveText('1,276.72')
  await figure.hover()
  await expect(page.getByRole('tooltip', { name: 'From step 1 (group_aggregate)' })).toBeVisible()

  const toggle = page.getByRole('button', { name: /How I got this \(1 step\)/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.locator('[data-step="1"]').getByRole('button').click()
  await expect(page.getByRole('table', { name: 'Rows returned by step 1' })).toBeVisible()
})

test('a figure the results do not contain is flagged', async ({ page }) => {
  await mockApi(page, { replies: [replies.flagged] })
  await loadSample(page)
  await ask(page, 'How far ahead is West?')
  await expect(page.getByText('1 figure not found in the computed results')).toBeVisible()
  await expect(page.locator('[data-figure="flagged"]')).toHaveText('41')
})

test('a chart answer can be viewed as a table, enlarged and downloaded', async ({ page }) => {
  await mockApi(page, { replies: [replies.chart] })
  await loadSample(page)
  await ask(page, 'Plot revenue by region')
  const card = page.getByRole('figure').filter({ hasText: 'Revenue by region' })
  await expect(card.getByRole('img', { name: 'Revenue by region' })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Download PNG' })).toHaveAttribute('download', 'revenue-by-region.png')
  await card.getByRole('button', { name: 'View as table' }).click()
  await expect(card.getByRole('cell', { name: 'West' })).toBeVisible()
  await card.getByRole('button', { name: 'Enlarge' }).click()
  await expect(page.getByRole('tab', { name: 'Chart' })).toHaveAttribute('aria-selected', 'true')
})

test('a follow-up chip asks the next question', async ({ page }) => {
  const api = await mockApi(page)
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await page.getByRole('group', { name: 'Follow-up questions' }).getByRole('button', { name: 'Chart this' }).click()
  await expect(page.getByRole('article', { name: 'Answer to: Chart this' })).toBeVisible()
  expect(api.asked).toEqual(['Average revenue by region', 'Chart this'])
})

test('an answer with no calculation says its numbers were not checked', async ({ page }) => {
  await mockApi(page, { replies: [replies.verified, replies.fromHistory] })
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await ask(page, 'Which is lowest?')
  const article = page.getByRole('article', { name: 'Answer to: Which is lowest?' })
  await expect(article).toContainText('No calculation ran for this answer, so its numbers were not checked.')
  await expect(article.getByText('Figures verified')).toHaveCount(0)
})

test('a rate limit explains what to do and keeps the question', async ({ page }) => {
  await mockApi(page, { replies: [replies.rateLimited] })
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await expect(page.getByRole('alert')).toContainText('rate-limiting. Wait a minute')
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('Average revenue by region')
})

test('a failed starter question is kept in the box to send again', async ({ page }) => {
  await mockApi(page, { replies: [replies.rateLimited] })
  await page.goto('/')
  await page.getByRole('button', { name: 'Average discount by channel' }).click()
  await expect(page.getByRole('alert')).toContainText('rate-limiting')
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('Average discount by channel')
})

test('a question that fails after switching datasets returns to its own dataset', async ({ page }) => {
  await mockApi(page, { replies: [replies.rateLimited], delayMs: 1500 })
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await page.getByRole('button', { name: 'New dataset' }).click()
  await page.getByRole('button', { name: 'Use sample sales data' }).click()
  const files = page.getByRole('navigation', { name: 'Datasets' }).getByRole('button', { name: 'sample-sales.csv' })
  await expect(files).toHaveCount(2)
  await page.waitForTimeout(2000)
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('')
  await files.first().click()
  await expect(page.getByRole('alert')).toContainText('rate-limiting')
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('Average revenue by region')
})

test('a stream cut off before the answer ends in an error, not a spinner', async ({ page }) => {
  await mockApi(page, { replies: [replies.cut] })
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await expect(page.getByRole('alert')).toContainText('The connection dropped')
  await expect(page.getByText('Choosing which calculation to run')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Question' })).toBeEnabled()
})

test('a restarted server is recovered by reloading the file once', async ({ page }) => {
  await mockApi(page, { replies: [replies.lost, replies.verified] })
  await loadSample(page)
  await ask(page, 'Average revenue by region')
  await expect(page.getByText('The server restarted, so I reloaded your file.')).toBeVisible()
  await expect(page.getByText('Figures verified')).toBeVisible()
})

test('the chosen theme survives a reload', async ({ page }) => {
  await mockApi(page)
  await page.goto('/')
  const toggle = page.getByRole('button', { name: /^Theme:/ }).last()
  await toggle.click() // system -> light
  await toggle.click() // light -> dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test.describe('phone', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('fits the screen and opens the data sheet', async ({ page }) => {
    await mockApi(page)
    await loadSample(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBe(0)
    await page.getByRole('button', { name: 'Data', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Dataset details' })
    await expect(sheet.getByRole('tab', { name: 'Columns (6)' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Data', exact: true })).toBeFocused()
  })
})

test('works with the keyboard alone', async ({ page }) => {
  await mockApi(page)
  await page.goto('/')
  const tabTo = async (name: string) => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      const label = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        return el?.getAttribute('aria-label') ?? el?.textContent?.trim() ?? ''
      })
      if (label === name) return
    }
    throw new Error(`could not tab to ${name}`)
  }
  await tabTo('Use sample sales data')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'sample-sales.csv', exact: true })).toBeVisible()
  await tabTo('Average units by region')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Figures verified')).toBeVisible()
  await tabTo('1,276.72')
  await expect(page.getByRole('tooltip', { name: 'From step 1 (group_aggregate)' })).toBeVisible()
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('shows the row count without counting up', async ({ page }) => {
    await mockApi(page)
    await loadSample(page)
    await expect(page.getByText('1,000 rows, 6 columns')).toBeVisible({ timeout: 100 })
  })
})
