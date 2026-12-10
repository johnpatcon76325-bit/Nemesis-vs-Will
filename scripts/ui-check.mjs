import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const BASE = 'http://127.0.0.1:4173/Nemesis-vs-Will/'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = fileURLToPath(new URL('../screenshots/', import.meta.url))

const SIGNATURES = [
  'Your useless toad brain is no match for me, Will.',
  'Did you close your eyes and throw a dart at the board, or was that actually intentional?',
  'I calculated the refutation to that garbage twelve moves ago.',
  'It is honestly embarrassing watching you try to play a game meant for thinkers.',
]
const KNEEL = 'Kneel before me, impotent child.'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    const log = document.querySelector('#speech-log')
    if (log) log.scrollTop = log.scrollHeight
  })
  const path = `${OUT.replace(/\/$/, '')}/${name}`
  await page.screenshot({ path, fullPage: false })
  console.log('screenshot', path)
}

async function drag(page, from, to) {
  const start = page.locator(`[data-square="${from}"]`)
  const end = page.locator(`[data-square="${to}"]`)
  const a = await start.boundingBox()
  const b = await end.boundingBox()
  assert(a && b, `missing square for drag ${from}-${to}`)
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 14 })
  await page.mouse.up()
}

async function clickMove(page, from, to) {
  await page.locator(`[data-square="${from}"]`).click()
  await page.locator(`[data-square="${to}"]`).click()
}

const preview = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  stdio: 'inherit',
  cwd: ROOT,
})

try {
  for (let i = 0; i < 50; i += 1) {
    try {
      const response = await fetch(BASE)
      if (response.ok) break
    } catch {
      /* server still booting */
    }
    if (i === 49) throw new Error('preview server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  await mkdir(OUT, { recursive: true })
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto(BASE)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.locator('#engine-chip', { hasText: 'ready' }).waitFor({ timeout: 20000 })
  await page.locator('#choose-white').click()
  await page.locator('#start-game').click()
  await page.locator('#board').waitFor()

  const openingFen = await page.locator('#board').getAttribute('data-fen')
  await drag(page, 'e2', 'e4')
  await page.waitForFunction((start) => document.querySelector('#board')?.getAttribute('data-fen') !== start, openingFen)
  await page.waitForFunction(() => (document.querySelector('#speech-log')?.textContent || '').includes('**Move 1:'), null, {
    timeout: 20000,
  })

  const speech = (await page.locator('#speech-log').innerText()) || ''
  assert(
    SIGNATURES.some((line) => speech.includes(line)),
    `first speech missed every signature line:\n${speech}`,
  )
  const header = speech.match(/\*\*Move 1: ([^ *]+)\*\*/)?.[1]
  assert(header, `missing move header in:\n${speech}`)
  const moves = (await page.locator('#move-list').innerText()) || ''
  assert(moves.includes('e4'), 'move list missing e4')
  assert(moves.includes(header), `move list missing engine SAN ${header}`)

  const fen = await page.locator('#board').getAttribute('data-fen')
  await page.reload()
  await page.locator('#board').waitFor()
  assert((await page.locator('#board').getAttribute('data-fen')) === fen, 'reload lost the position')
  assert(((await page.locator('#speech-log').innerText()) || '').includes('**Move 1:'), 'reload lost the speech')

  await page.locator('[data-square="b1"]').click()
  await page.locator('[data-square="c4"]').click()
  await page.waitForFunction(() => /illegal|rules/i.test(document.querySelector('#speech-log')?.textContent || ''))
  assert((await page.locator('#board').getAttribute('data-fen')) === fen, 'illegal move changed the position')

  const topLeft = () => page.locator('#board [data-square]').first().getAttribute('data-square')
  const beforeFlip = await topLeft()
  await page.locator('#flip').click()
  const afterFlip = await topLeft()
  assert(beforeFlip !== afterFlip, 'flip did not change the board orientation')
  await page.locator('#flip').click()
  assert((await topLeft()) === beforeFlip, 'second flip did not restore orientation')

  await clickMove(page, 'g1', 'f3')
  await page.waitForFunction(() => (document.querySelector('#speech-log')?.textContent || '').includes('**Move 2:'), null, {
    timeout: 20000,
  })

  await shot(page, 'desktop_game.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'mobile_game.png')
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.locator('#new-game').click()
  await page.locator('#confirm-new').click()
  await page.waitForFunction(() => (document.querySelector('#board')?.getAttribute('data-fen') || '').includes('w KQkq'))
  await clickMove(page, 'f2', 'f3')
  await page.waitForFunction(() => (document.querySelector('#move-list')?.textContent || '').includes('e5'), null, {
    timeout: 20000,
  })
  await clickMove(page, 'g2', 'g4')
  await page.locator('#verdict').waitFor({ timeout: 20000 })
  const mateText = (await page.locator('#speech-log').innerText()) || ''
  const verdict = (await page.locator('#verdict').innerText()) || ''
  assert(/checkmate/i.test(verdict), `verdict was:\n${verdict}`)
  assert(mateText.includes('**Move 2: Qh4#**'), `expected fool's mate speech, got:\n${mateText}`)
  assert(mateText.trimEnd().endsWith(KNEEL), `checkmate speech did not end with the phrase:\n${mateText}`)
  assert((await page.locator('#status').innerText()) === 'Checkmate.', 'status did not say Checkmate')

  await shot(page, 'desktop_checkmate.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'mobile_checkmate.png')
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.evaluate(() => {
    localStorage.setItem(
      'will-vs-nemesis-game',
      JSON.stringify({
        v: 1,
        sans: [],
        setupFen: '8/P6k/8/8/8/8/8/4K3 w - - 0 40',
        willColor: 'w',
        orientation: 'w',
        speeches: [],
        status: 'playing',
        resultReason: null,
        lastEval: null,
        usedLines: [],
        illegalCount: 0,
      }),
    )
  })
  await page.reload()
  await page.locator('#board').waitFor()
  await clickMove(page, 'a7', 'a8')
  await page.locator('#promo-q').waitFor()
  await page.locator('#promo-r').click()
  await page.waitForFunction(() => (document.querySelector('#board')?.getAttribute('data-fen') || '').startsWith('R'))

  await page.locator('#new-game').click()
  await page.locator('#confirm-new').click()
  await page.locator('#resign').click()
  await page.locator('#confirm-resign').click()
  const resignText = (await page.locator('#speech-log .bubble').last().innerText()) || ''
  assert(resignText.trimEnd().endsWith(KNEEL), `resign speech did not end with the phrase:\n${resignText}`)
  assert(!resignText.includes('**Move'), 'resign speech should not be a move header')

  assert(errors.length === 0, `browser errors:\n${errors.join('\n')}`)
  await browser.close()
  console.log('ui check passed')
} finally {
  preview.kill('SIGTERM')
}
