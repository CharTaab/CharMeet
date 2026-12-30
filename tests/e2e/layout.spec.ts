import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { csrf, origin, prepareWorkspace } from './workspace'

const username = 'layout-' + randomBytes(4).toString('hex')
const password = 'Test-' + randomBytes(24).toString('base64url')
test.beforeAll(() => prepareWorkspace(username, password))

test('portal layouts fit English and Persian screens', async ({ page }) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/login')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL('**/home')
  const response = await page.request.post('/api/v1/meetings', { headers: csrf, data: {
    title: 'Workspace design review', kind: 'instant', startAt: null, endAt: null, timeZone: 'UTC', allowGuests: true,
  } })
  expect(response.ok()).toBe(true)
  const { id, slug } = await response.json()
  const redirect = 'http://127.0.0.1:18789/callback'
  const registration = await page.request.post('/oauth/register', { data: { client_name: 'Layout review', redirect_uris: [redirect] } })
  const params = new URLSearchParams({
    client_id: (await registration.json()).client_id, redirect_uri: redirect, response_type: 'code',
    code_challenge_method: 'S256', code_challenge: randomBytes(32).toString('base64url'), resource: origin + '/mcp',
  })
  expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/)
  for (const language of ['en', 'fa']) {
    await page.evaluate(lang => localStorage.setItem('charmeet-language', lang), language)
    for (const path of ['/login', '/home', '/calendar', '/meetings/new', '/meetings/new?kind=instant',
      '/meetings/' + id, '/meetings/' + id + '/edit', '/settings', '/admin',
      '/connect/mcp?' + params, '/m/' + slug, '/m/' + slug + '/wait', '/m/' + slug + '/live', '/missing']) {
      if (path === '/login') await page.route('**/api/v1/auth/me', route => route.fulfill({ json: { account: null } }))
      await page.goto(path)
      await page.locator('h1').first().waitFor()
      if (path === '/login') await page.unroute('**/api/v1/auth/me')
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'fa' ? 'rtl' : 'ltr')
      if (path.startsWith('/connect')) await page.getByRole('checkbox').first().waitFor()
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
        const problems = await page.evaluate(async () => {
          await document.fonts.ready
          const issues: string[] = []
          if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflow')
          for (const el of document.querySelectorAll<HTMLElement>('button, .button, input, select, textarea')) {
            const rect = el.getBoundingClientRect()
            if (!rect.width || !rect.height) continue
            if (rect.left < -1 || rect.right > innerWidth + 1 || (rect.height < 44 || rect.width < 44) && el.matches('button, .button') ||
              el.matches('button, .button') && el.scrollWidth > el.clientWidth + 1) {
              issues.push(el.className + ' ' + el.textContent?.slice(0, 35))
            }
          }
          return issues
        })
        expect.soft(problems, language + ' ' + width + ' ' + path.split('?')[0]).toEqual([])
      }
    }
  }
  expect(errors).toEqual([])
})
