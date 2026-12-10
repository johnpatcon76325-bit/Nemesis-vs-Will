import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = fileURLToPath(new URL('../screenshots/', import.meta.url))
const BASE = process.env.SHOT_URL || 'http://127.0.0.1:4173/Nemesis-vs-Will/'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'

const preview = process.env.SHOT_URL
  ? null
  : spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
      stdio: 'inherit',
      cwd: ROOT,
    })

try {
  if (!process.env.SHOT_URL) {
    for (let i = 0; i < 50; i += 1) {
      try {
        const response = await fetch(BASE)
        if (response.ok) break
      } catch {
        /* booting */
      }
      if (i === 49) throw new Error('preview did not start')
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  await mkdir(OUT, { recursive: true })
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const failed = []
  page.on('response', (response) => {
    if (response.status() === 404) failed.push(response.url())
  })
  page.on('pageerror', (error) => failed.push(String(error)))
  await page.goto(BASE)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.locator('#mode-training').waitFor({ timeout: 20000 })
  await page.locator('#engine-chip', { hasText: 'Training' }).waitFor({ timeout: 20000 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${OUT}/training_setup.png` })
  await page.locator('#start-game').click()
  await page.locator('#undo').waitFor()
  await page.locator('[data-square="e2"]').click()
  await page.locator('[data-square="e4"]').click()
  await page.waitForFunction(() => (document.querySelector('#speech-log')?.textContent || '').includes('**Move 1:'), null, {
    timeout: 20000,
  })
  await page.locator('[data-square="e1"]').click()
  await page.locator('[data-square="e2"]').click()
  await page.waitForFunction(() => (document.querySelector('#speech-log')?.textContent || '').includes('Tip:'), null, {
    timeout: 20000,
  })
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    const log = document.querySelector('#speech-log')
    if (log) log.scrollTop = log.scrollHeight
  })
  await page.screenshot({ path: `${OUT}/training_tip.png` })
  const speech = await page.locator('#speech-log').innerText()
  if (!speech.includes('Tip:')) throw new Error(speech)
  if (failed.length) throw new Error(failed.join('\n'))
  console.log('training screenshots ok')
  await browser.close()
} finally {
  preview?.kill('SIGTERM')
}
