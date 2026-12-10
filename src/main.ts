import '@fontsource/cinzel/600.css'
import '@fontsource/cinzel/700.css'
import '@fontsource/source-serif-4/400.css'
import '@fontsource/source-serif-4/600.css'
import type { Color, Move, PieceSymbol, Square } from 'chess.js'
import { playMoveSound } from './audio'
import { Engine, SearchCancelled } from './engine'
import { castleRookSquares, Session } from './session'
import { loadMuted, loadSession, saveMuted, saveSession } from './storage'
import { animateSquares, paintTargets, render, type UiState } from './view'
import './style.css'

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('missing app root')

const engine = new Engine()
let session: Session | null = loadSession()
let screen: UiState['screen'] = session ? 'game' : 'gate'
let gateColor: Color = 'w'
let newColor: Color = 'w'
let selected: Square | null = null
let thinking = false
let engineReady = false
let engineError: string | null = null
let modal: UiState['modal'] = 'none'
let pending: { from: Square; to: Square } | null = null
let muted = loadMuted()
let searchGen = 0

type Drag = {
  from: Square
  pointer: number
  x: number
  y: number
  active: boolean
  originSelected: boolean
}
let drag: Drag | null = null

function ui(): UiState {
  return {
    screen,
    gateColor,
    selected,
    targets: selected ? targetsFor(selected) : [],
    thinking,
    engineReady,
    engineError,
    modal,
    promoColor: session?.willColor ?? 'w',
    muted,
    newColor,
  }
}

function targetsFor(square: Square): { to: Square; capture: boolean }[] {
  if (!session || thinking || session.status !== 'playing' || session.turn() !== session.willColor) return []
  if (!/^[a-h][1-8]$/.test(square)) return []
  return session.chess.moves({ square, verbose: true }).map((move) => ({ to: move.to, capture: move.isCapture() }))
}

function renderAll(): void {
  render(root!, session, ui())
  if (modal === 'promote') document.getElementById('promo-q')?.focus()
}

function hideGhost(): void {
  document.getElementById('drag-ghost')?.remove()
  document.querySelectorAll('.lifting').forEach((el) => el.classList.remove('lifting'))
}

function moveGhost(x: number, y: number): void {
  const ghost = document.getElementById('drag-ghost')
  if (!ghost) return
  ghost.style.left = `${x}px`
  ghost.style.top = `${y}px`
}

function showGhost(from: Square, x: number, y: number): void {
  const img = document.querySelector(`[data-square="${from}"] .piece`)
  if (!(img instanceof HTMLImageElement)) return
  document.querySelector(`[data-square="${from}"]`)?.classList.add('lifting')
  const ghost = document.createElement('img')
  ghost.id = 'drag-ghost'
  ghost.alt = ''
  ghost.src = img.src
  const size = document.querySelector('.sq')?.getBoundingClientRect().width ?? 48
  ghost.style.width = `${size}px`
  ghost.style.height = `${size}px`
  document.body.appendChild(ghost)
  moveGhost(x, y)
}

function animateMove(move: Move): void {
  const pairs = [{ from: move.from, to: move.to }]
  const rook = castleRookSquares(move)
  if (rook) pairs.push(rook)
  animateSquares(pairs)
}

async function nemesisIfNeeded(): Promise<void> {
  if (!session || session.status !== 'playing' || session.turn() === session.willColor) return
  const gen = ++searchGen
  const fen = session.fen()
  thinking = true
  selected = null
  renderAll()
  try {
    const result = await engine.go(fen)
    if (gen !== searchGen || !session || session.fen() !== fen) return
    const applied = session.applyUci(result.bestmove, { cp: result.cp, mate: result.mate })
    playMoveSound(applied.move.isCapture(), muted)
    saveSession(session)
    thinking = false
    renderAll()
    animateMove(applied.move)
  } catch (error) {
    if (error instanceof SearchCancelled || gen !== searchGen) return
    engineError = error instanceof Error ? error.message : 'NEMESIS lost the thread.'
    thinking = false
    renderAll()
  }
}

function startGame(color: Color): void {
  searchGen += 1
  engine.cancel()
  thinking = false
  session = Session.create(color)
  screen = 'game'
  modal = 'none'
  selected = null
  pending = null
  engineError = null
  saveSession(session)
  renderAll()
  void engine.newGame().catch(() => undefined)
  void nemesisIfNeeded()
}

function commit(from: string, to: string, promotion?: string): void {
  if (!session || thinking) return
  const result = session.tryWillMove(from, to, promotion)
  if (!result.ok) {
    if (result.reason === 'promotion') {
      if (/^[a-h][1-8]$/.test(from) && /^[a-h][1-8]$/.test(to)) {
        pending = { from: from as Square, to: to as Square }
        modal = 'promote'
        selected = null
        renderAll()
      }
      return
    }
    selected = null
    pending = null
    if (result.reason === 'illegal') {
      saveSession(session)
      renderAll()
      document.getElementById('board')?.classList.add('shake')
    }
    return
  }
  selected = null
  pending = null
  modal = 'none'
  playMoveSound(result.move.isCapture(), muted)
  saveSession(session)
  renderAll()
  animateMove(result.move)
  if (session.status === 'playing') void nemesisIfNeeded()
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const squareEl = target.closest('[data-square]')
  if (!(squareEl instanceof HTMLElement)) return
  if (modal !== 'none' || !session || thinking || session.status !== 'playing') return
  event.preventDefault()
  const square = squareEl.dataset.square ?? ''
  if (!/^[a-h][1-8]$/.test(square)) return
  const sq = square as Square
  const piece = session.chess.get(sq)
  if (piece?.color === session.willColor && session.turn() === session.willColor) {
    drag = { from: sq, pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false, originSelected: selected === sq }
    selected = sq
    paintTargets(sq, targetsFor(sq))
    squareEl.setPointerCapture(event.pointerId)
    return
  }
  if (selected) commit(selected, sq)
  else if (piece) commit(sq, sq)
}

function onPointerMove(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointer) return
  const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y)
  if (!drag.active && distance > 6) {
    drag.active = true
    showGhost(drag.from, event.clientX, event.clientY)
  } else if (drag.active) moveGhost(event.clientX, event.clientY)
}

function onPointerUp(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointer) return
  const info = drag
  drag = null
  hideGhost()
  if (!info.active) {
    if (info.originSelected) {
      selected = null
      paintTargets(null, [])
    }
    return
  }
  const hit = document.elementFromPoint(event.clientX, event.clientY)
  const squareEl = hit instanceof Element ? hit.closest('[data-square]') : null
  const to = squareEl instanceof HTMLElement ? squareEl.dataset.square : null
  if (to && to !== info.from) commit(info.from, to)
  else paintTargets(selected, targetsFor(info.from))
}

function onClick(event: MouseEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest('[data-action]')
  if (!(button instanceof HTMLElement)) return
  const action = button.dataset.action
  if (action === 'gate-color' || action === 'new-color') {
    const color = button.dataset.color === 'b' ? 'b' : 'w'
    if (action === 'gate-color') gateColor = color
    else newColor = color
    renderAll()
    return
  }
  if (action === 'start') {
    startGame(gateColor)
    return
  }
  if (action === 'flip' && session) {
    session.flip()
    saveSession(session)
    selected = null
    renderAll()
    return
  }
  if (action === 'mute') {
    muted = !muted
    saveMuted(muted)
    renderAll()
    return
  }
  if (action === 'new') {
    modal = 'new'
    newColor = 'w'
    renderAll()
    return
  }
  if (action === 'resign') {
    modal = 'resign'
    renderAll()
    return
  }
  if (action === 'cancel') {
    modal = 'none'
    pending = null
    renderAll()
    return
  }
  if (action === 'confirm-resign' && session) {
    searchGen += 1
    engine.cancel()
    thinking = false
    session.resign()
    modal = 'none'
    selected = null
    saveSession(session)
    renderAll()
    return
  }
  if (action === 'confirm-new') {
    startGame(newColor)
    return
  }
  if (action === 'promote' && pending) {
    const piece = button.dataset.piece
    if (piece === 'q' || piece === 'r' || piece === 'b' || piece === 'n') {
      const from = pending.from
      const to = pending.to
      modal = 'none'
      commit(from, to, piece as PieceSymbol)
    }
  }
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' && modal !== 'none') {
    modal = 'none'
    pending = null
    renderAll()
  }
}

root.addEventListener('pointerdown', onPointerDown)
root.addEventListener('pointermove', onPointerMove)
root.addEventListener('pointerup', onPointerUp)
root.addEventListener('pointercancel', () => {
  drag = null
  hideGhost()
})
root.addEventListener('click', onClick)
root.addEventListener('contextmenu', (event) => {
  if (event.target instanceof Element && event.target.closest('#board')) event.preventDefault()
})
window.addEventListener('keydown', onKey)

renderAll()

void engine
  .whenReady()
  .then(() => {
    engineReady = true
    renderAll()
    void nemesisIfNeeded()
  })
  .catch(() => {
    engineError = 'The engine failed to wake. Reload and try again.'
    engineReady = false
    renderAll()
  })

if (import.meta.env.PROD && !navigator.webdriver && !location.search.includes('nosw=1')) {
  const workerUrl = new URL('sw.js', document.baseURI)
  navigator.serviceWorker.register(workerUrl.href).catch(() => undefined)
}
