import { type Color, type PieceSymbol, type Square } from 'chess.js'
import { asset } from './config'
import type { Scoreline } from './record'
import { capturedBy, fullmoveOfLast, materialCounts, type Session } from './session'
import type { Mistake } from './review'
import { ELO_MAX, ELO_MIN, type PlayMode } from './strength'
import type { DrawReason, EvalInfo } from './types'

export type UiState = {
  screen: 'gate' | 'game'
  gateColor: Color
  selected: Square | null
  targets: { to: Square; capture: boolean }[]
  thinking: boolean
  engineReady: boolean
  engineError: string | null
  modal: 'none' | 'resign' | 'new' | 'promote'
  promoColor: Color
  muted: boolean
  newColor: Color
  mode: PlayMode
  elo: number
  adaptive: boolean
  record: { training: Scoreline; full: Scoreline }
  reviewing: boolean
  mistakes: Mistake[] | null
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function pieceSrc(color: Color, type: PieceSymbol): string {
  return asset(`pieces/${color}${type.toUpperCase()}.svg`)
}

function evalLabel(info: EvalInfo | null): string {
  if (!info) return 'NEMESIS —'
  if (info.mate != null) return info.mate > 0 ? `NEMESIS M${info.mate}` : `NEMESIS -M${Math.abs(info.mate)}`
  if (info.cp == null) return 'NEMESIS —'
  const pawns = info.cp / 100
  const sign = pawns > 0 ? '+' : ''
  return `NEMESIS ${sign}${pawns.toFixed(1)}`
}

function bottomFill(session: Session): number {
  const info = session.lastEval
  if (!info) return 0.5
  const whiteSign = session.nemesisColor() === 'w' ? 1 : -1
  const bottomSign = session.orientation === 'w' ? 1 : -1
  if (info.mate != null) {
    const bottomMate = info.mate * whiteSign * bottomSign
    return bottomMate > 0 ? 0.97 : 0.03
  }
  if (info.cp == null) return 0.5
  const pawns = (info.cp * whiteSign * bottomSign) / 100
  return 1 / (1 + Math.exp(-pawns * 0.55))
}

function statusText(session: Session, ui: UiState): string {
  if (ui.engineError) return ui.engineError
  if (session.status === 'nemesis-win') return 'Checkmate.'
  if (session.status === 'will-win') return 'Will wins.'
  if (session.status === 'resign') return 'Will resigned.'
  if (session.status === 'draw') return drawTitle(session.resultReason)
  if (ui.thinking || (!ui.engineReady && session.turn() !== session.willColor)) return 'NEMESIS is thinking.'
  if (session.chess.inCheck()) return 'Check. Your move, Will.'
  if (session.turn() === session.willColor) return 'Your move, Will.'
  return 'NEMESIS is thinking.'
}

function drawTitle(reason: string | null): string {
  switch (reason as DrawReason | null) {
    case 'stalemate':
      return 'Drawn by stalemate.'
    case 'threefold':
      return 'Drawn by threefold repetition.'
    case 'fifty':
      return 'Drawn by the fifty-move rule.'
    case 'insufficient':
      return 'Drawn by insufficient material.'
    default:
      return 'Drawn.'
  }
}

function verdict(session: Session): string {
  if (session.status === 'playing') return ''
  const map: Record<Exclude<Session['status'], 'playing'>, { kicker: string; title: string }> = {
    'nemesis-win': { kicker: 'The court has ruled', title: 'Checkmate' },
    resign: { kicker: 'You left the board', title: 'Resigned' },
    'will-win': { kicker: 'An outrage', title: 'Will wins' },
    draw: { kicker: 'A technicality', title: 'Drawn' },
  }
  const item = map[session.status]
  const detail = session.status === 'draw' ? drawTitle(session.resultReason) : session.status === 'nemesis-win' ? 'NEMESIS delivers the last word.' : ''
  return `<div class="verdict verdict--${session.status}" id="verdict" role="status">
    <p class="kicker">${esc(item.kicker)}</p>
    <h2>${esc(item.title)}</h2>
    ${detail ? `<p class="verdict-detail">${esc(detail)}</p>` : ''}
  </div>`
}

function plate(session: Session, color: Color): string {
  const name = color === session.willColor ? 'Will' : 'NEMESIS'
  const taken = capturedBy(session.chess)[color]
  const enemy: Color = color === 'w' ? 'b' : 'w'
  const counts = materialCounts(session.chess)
  const ahead = (color === 'w' ? counts.w : counts.b) - (color === 'w' ? counts.b : counts.w)
  const active = session.status === 'playing' && session.turn() === color
  const caps = taken.map((type) => `<img class="cap" alt="" src="${esc(pieceSrc(enemy, type))}" />`).join('')
  return `<div class="plate ${active ? 'plate--active' : ''}">
    <span class="who"><i class="pip"></i>${esc(name)}</span>
    <span class="caps">${caps}</span>
    ${ahead > 0 ? `<span class="plus">+${ahead}</span>` : ''}
  </div>`
}

function moveRows(session: Session): string {
  const moves = session.chess.history({ verbose: true })
  if (moves.length === 0) return '<p class="empty" id="move-list">No blood on the board yet.</p>'
  const lastFull = fullmoveOfLast(session.chess)
  const numbers: number[] = []
  let n = lastFull
  let color = moves[moves.length - 1]?.color ?? 'w'
  for (let i = moves.length - 1; i >= 0; i -= 1) {
    numbers[i] = n
    if (color === 'w') n -= 1
    color = color === 'w' ? 'b' : 'w'
  }
  const rows: string[] = []
  let index = 0
  if (moves[0]?.color === 'b') {
    const san = moves[0].san
    rows.push(
      `<li><span class="mn">${numbers[0]}.</span><span class="ms ghost">…</span><span class="ms ${moves[0].color === session.willColor ? 'will' : 'nemesis'}">${esc(san)}</span></li>`,
    )
    index = 1
  }
  for (; index < moves.length; index += 2) {
    const white = moves[index]
    const black = moves[index + 1]
    if (!white) break
    const whiteClass = white.color === session.willColor ? 'will' : 'nemesis'
    const blackHtml = black
      ? `<span class="ms ${black.color === session.willColor ? 'will' : 'nemesis'}">${esc(black.san)}</span>`
      : ''
    rows.push(`<li><span class="mn">${numbers[index]}.</span><span class="ms ${whiteClass}">${esc(white.san)}</span>${blackHtml}</li>`)
  }
  return `<ol class="moves" id="move-list">${rows.join('')}</ol>`
}

function board(session: Session, ui: UiState): string {
  const files = session.orientation === 'w' ? FILES : [...FILES].reverse()
  const ranks = session.orientation === 'w' ? RANKS : [...RANKS].reverse()
  const last = session.chess.history({ verbose: true }).at(-1)
  const checkSquare =
    session.chess.inCheck()
      ? session.chess.findPiece({ type: 'k', color: session.chess.turn() })[0] ?? null
      : null
  const targetSet = new Map(ui.targets.map((target) => [target.to, target.capture]))
  const squares = ranks
    .map((rank) =>
      files
        .map((file) => {
          const square = `${file}${rank}` as Square
          const piece = session.chess.get(square)
          const light = session.chess.squareColor(square) === 'light'
          const classes = ['sq', light ? 'light' : 'dark']
          if (last && (last.from === square || last.to === square)) classes.push('last')
          if (ui.selected === square) classes.push('selected')
          if (targetSet.has(square)) classes.push('target')
          if (targetSet.get(square)) classes.push('capture')
          if (checkSquare === square) classes.push('check')
          const showFile = session.orientation === 'w' ? rank === '1' : rank === '8'
          const showRank = session.orientation === 'w' ? file === 'a' : file === 'h'
          const label = piece ? `${square}, ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : square
          const img = piece ? `<img class="piece" alt="" draggable="false" src="${esc(pieceSrc(piece.color, piece.type))}" />` : ''
          return `<button type="button" class="${classes.join(' ')}" data-square="${square}" aria-label="${esc(label)}">
            ${showRank ? `<span class="coord rank">${rank}</span>` : ''}
            ${showFile ? `<span class="coord file">${file}</span>` : ''}
            ${img}
          </button>`
        })
        .join(''),
    )
    .join('')
  const locked = ui.thinking || session.status !== 'playing' ? ' board--locked' : ''
  return `<div class="board-row">
    <div class="eval" id="eval" aria-hidden="true" title="${esc(evalLabel(session.lastEval))}">
      <div class="eval-fill" style="height:${(bottomFill(session) * 100).toFixed(1)}%"></div>
    </div>
    <div class="board${locked}" id="board" data-fen="${esc(session.fen())}" data-turn="${session.turn()}" role="grid" aria-label="Chessboard">${squares}</div>
  </div>`
}

function speechLog(session: Session | null): string {
  if (!session || session.speeches.length === 0) {
    return '<div class="speech-log" id="speech-log"><p class="empty">NEMESIS has not spoken. That will not last.</p></div>'
  }
  const bubbles = session.speeches
    .map((speech) => {
      const lines = speech.text.split('\n')
      const header = lines[0]?.startsWith('**Move ') ? lines[0] : ''
      const body = header ? lines.slice(1).join('\n') : speech.text
      return `<article class="bubble ${speech.kind === 'note' ? 'bubble--note' : ''}">
        <p class="who-line">NEMESIS</p>
        ${header ? `<p class="bubble-header">${esc(header)}</p>` : ''}
        <p class="bubble-body">${esc(body)}</p>
      </article>`
    })
    .join('')
  return `<div class="speech-log" id="speech-log" aria-live="polite">${bubbles}</div>`
}

function materialLine(session: Session): string {
  const delta = session.materialDelta()
  const text = delta === 0 ? 'Material · even' : delta > 0 ? `Material · NEMESIS +${delta}` : `Material · Will +${-delta}`
  return `<p class="material" id="material">${esc(text)}</p>`
}

function recordText(ui: UiState, mode: PlayMode): string {
  const line = ui.record[mode]
  const name = mode === 'training' ? `Training ${ui.elo}` : 'Full Nemesis'
  return `${name} · ${line.w}W ${line.l}L ${line.d}D`
}

function setupControls(ui: UiState): string {
  const training = ui.mode === 'training'
  return `<div class="setup">
    <div class="colors" role="group" aria-label="Strength">
      <button type="button" class="choice ${training ? 'selected' : ''}" data-action="mode" data-mode="training" id="mode-training" aria-pressed="${training}">Training</button>
      <button type="button" class="choice ${training ? '' : 'selected'}" data-action="mode" data-mode="full" id="mode-full" aria-pressed="${!training}">Full Nemesis</button>
    </div>
    <div class="elo-box ${training ? '' : 'is-hidden'}" id="elo-panel">
      <label class="elo-label" for="elo-slider">NEMESIS Elo <output id="elo-readout">${ui.elo}</output></label>
      <input id="elo-slider" type="range" min="${ELO_MIN}" max="${ELO_MAX}" step="50" value="${ui.elo}" />
      <label class="check"><input id="adaptive" type="checkbox" ${ui.adaptive ? 'checked' : ''} /> Adaptive · win +50, loss −50</label>
    </div>
    <p class="record" id="record">${esc(recordText(ui, ui.mode))}</p>
  </div>`
}

function actions(session: Session, ui: UiState): string {
  const resignDisabled = session.status !== 'playing' ? 'disabled' : ''
  const training = session.mode === 'training'
  const undo = training ? '<button type="button" class="btn" data-action="undo" id="undo">Undo</button>' : ''
  const hint = training && session.status === 'playing' ? '<button type="button" class="btn" data-action="hint" id="hint">Hint</button>' : ''
  const review =
    session.status !== 'playing'
      ? `<button type="button" class="btn" data-action="review" id="review" ${ui.reviewing ? 'disabled' : ''}>${ui.reviewing ? 'Reviewing…' : 'Review mistakes'}</button>`
      : ''
  return `<div class="actions">
    <button type="button" class="btn" data-action="new" id="new-game">New game</button>
    <button type="button" class="btn" data-action="resign" id="resign" ${resignDisabled}>Resign</button>
    <button type="button" class="btn" data-action="flip" id="flip">Flip board</button>
    <button type="button" class="btn" data-action="mute" id="mute" aria-pressed="${ui.muted ? 'true' : 'false'}">${ui.muted ? 'Sound off' : 'Sound on'}</button>
    ${undo}${hint}${review}
  </div>`
}

function reviewList(ui: UiState): string {
  if (!ui.mistakes) return ''
  if (ui.mistakes.length === 0) return '<p class="review" id="mistakes">No clear mistakes. Annoyingly tidy, Will.</p>'
  const items = ui.mistakes
    .map(
      (mistake) =>
        `<li><span class="mn">${mistake.fullmove}.</span> ${esc(mistake.san)} dropped ${mistake.dropPawns.toFixed(1)}. Better: <strong>${esc(mistake.better)}</strong></li>`,
    )
    .join('')
  return `<div class="review" id="mistakes"><h2 class="panel-title">Biggest mistakes</h2><ol>${items}</ol></div>`
}

function modal(ui: UiState): string {
  if (ui.modal === 'resign') {
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="resign-title">
      <p class="kicker">Mercy is not on the menu</p>
      <h2 id="resign-title">Resign the game?</h2>
      <p>NEMESIS will accept, and will not be humble about it.</p>
      <div class="modal-actions">
        <button type="button" class="btn primary" data-action="confirm-resign" id="confirm-resign">Resign</button>
        <button type="button" class="btn" data-action="cancel" id="cancel-modal">Keep fighting</button>
      </div>
    </div></div>`
  }
  if (ui.modal === 'new') {
    return `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="new-title">
      <p class="kicker">Another round</p>
      <h2 id="new-title">Sit down again, Will</h2>
      <div class="colors">
        <button type="button" class="choice ${ui.newColor === 'w' ? 'selected' : ''}" data-action="new-color" data-color="w" id="new-white">White</button>
        <button type="button" class="choice ${ui.newColor === 'b' ? 'selected' : ''}" data-action="new-color" data-color="b" id="new-black">Black</button>
      </div>
      ${setupControls(ui)}
      <div class="modal-actions">
        <button type="button" class="btn primary" data-action="confirm-new" id="confirm-new">Begin</button>
        <button type="button" class="btn" data-action="cancel" id="cancel-modal">Cancel</button>
      </div>
    </div></div>`
  }
  if (ui.modal === 'promote') {
    const pieces: PieceSymbol[] = ['q', 'r', 'b', 'n']
    const buttons = pieces
      .map(
        (type) =>
          `<button type="button" class="promo" data-action="promote" data-piece="${type}" id="promo-${type}" aria-label="Promote to ${type}"><img alt="" src="${esc(pieceSrc(ui.promoColor, type))}" /></button>`,
      )
      .join('')
    return `<div class="modal-back"><div class="modal modal--promo" role="dialog" aria-modal="true" aria-labelledby="promo-title">
      <h2 id="promo-title">Promote the pawn</h2>
      <div class="promo-row">${buttons}</div>
      <button type="button" class="btn" data-action="cancel" id="cancel-promo">Cancel</button>
    </div></div>`
  }
  return ''
}

function gate(ui: UiState): string {
  const engine = ui.engineError ? ui.engineError : ui.engineReady ? 'Engine awake' : 'Engine waking'
  return `<section class="gate">
    <p class="kicker">The Black Court</p>
    <h2 class="gate-title">NEMESIS</h2>
    <p class="lede">has been waiting for you, Will.</p>
    <p class="lore">Training is the default, near your strength, with takebacks. Full Nemesis is skill 20 and does not give the move back.</p>
    <div class="colors" role="group" aria-label="Choose a color">
      <button type="button" class="choice ${ui.gateColor === 'w' ? 'selected' : ''}" data-action="gate-color" data-color="w" id="choose-white" aria-pressed="${ui.gateColor === 'w'}">Play White</button>
      <button type="button" class="choice ${ui.gateColor === 'b' ? 'selected' : ''}" data-action="gate-color" data-color="b" id="choose-black" aria-pressed="${ui.gateColor === 'b'}">Play Black</button>
    </div>
    ${setupControls(ui)}
    <button type="button" class="btn primary gate-start" data-action="start" id="start-game">Sit down</button>
    <p class="engine-note">${esc(engine)}</p>
  </section>`
}

function header(ui: UiState): string {
  const chip = ui.engineError ? 'Engine error' : ui.engineReady ? recordText(ui, ui.mode) : 'Engine waking'
  return `<header class="top">
    <div>
      <p class="kicker">Will versus</p>
      <h1>NEMESIS</h1>
    </div>
    <p class="chip" id="engine-chip">${esc(chip)}</p>
  </header>`
}

export function render(root: HTMLElement, session: Session | null, ui: UiState): void {
  const game =
    ui.screen === 'game' && session
      ? `<div class="stage">
          <section class="board-col">
            ${plate(session, session.orientation === 'w' ? 'b' : 'w')}
            ${board(session, ui)}
            ${plate(session, session.orientation)}
            ${actions(session, ui)}
          </section>
          <aside class="side">
            <div class="side-top">
              ${verdict(session)}
              <p class="status" id="status">${esc(statusText(session, ui))}</p>
              ${speechLog(session)}
              <p class="eval-label" id="eval-label">${esc(evalLabel(session.lastEval))}</p>
              <p class="record" id="live-record">${esc(recordText(ui, session.mode))}</p>
              ${materialLine(session)}
            </div>
            <div class="side-bottom">
              ${reviewList(ui)}
              <h2 class="panel-title">Moves</h2>
              ${moveRows(session)}
            </div>
          </aside>
        </div>`
      : gate(ui)
  root.innerHTML = `${header(ui)}${game}${modal(ui)}<footer class="foot">Stockfish 19 runs in this browser. Nothing is sent anywhere.</footer>`
  const pin = () => {
    const log = document.getElementById('speech-log')
    if (log) log.scrollTop = log.scrollHeight
    const moves = document.getElementById('move-list')
    if (moves) moves.scrollTop = moves.scrollHeight
  }
  pin()
  requestAnimationFrame(pin)
}

export function paintTargets(selected: Square | null, targets: { to: Square; capture: boolean }[]): void {
  document.querySelectorAll('.sq').forEach((square) => {
    square.classList.remove('selected', 'target', 'capture')
  })
  if (!selected) return
  document.querySelector(`[data-square="${selected}"]`)?.classList.add('selected')
  for (const target of targets) {
    const el = document.querySelector(`[data-square="${target.to}"]`)
    el?.classList.add('target')
    if (target.capture) el?.classList.add('capture')
  }
}

export function animateSquares(pairs: { from: Square; to: Square }[]): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const pair of pairs) {
    const piece = document.querySelector(`[data-square="${pair.to}"] .piece`)
    const from = document.querySelector(`[data-square="${pair.from}"]`)
    const to = document.querySelector(`[data-square="${pair.to}"]`)
    if (!(piece instanceof HTMLElement) || !from || !to) continue
    const a = from.getBoundingClientRect()
    const b = to.getBoundingClientRect()
    piece.animate(
      [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'translate(0, 0)' }],
      { duration: 170, easing: 'ease-out' },
    )
  }
}
