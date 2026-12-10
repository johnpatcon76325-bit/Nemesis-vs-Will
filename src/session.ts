import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import { detectOpening } from './openings'
import {
  composeCheckmate,
  composeDraw,
  composeIllegal,
  composeMoveSpeech,
  composeResign,
  composeWillWin,
  type Phase,
  type SpeechContext,
} from './speech'
import type { PlayMode, StrengthProfile } from './strength'
import type { Outcome } from './record'
import type { DrawReason, EvalInfo, GameStatus, ResultReason, Speech } from './types'

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export type TryResult =
  | { ok: true; move: Move }
  | { ok: false; reason: 'illegal' | 'promotion' | 'busy' | 'over'; speech?: string }

type Saved = {
  v: 1 | 2
  sans: string[]
  setupFen: string | null
  willColor: Color
  orientation: Color
  speeches: Speech[]
  status: GameStatus
  resultReason: ResultReason | null
  lastEval: EvalInfo | null
  usedLines: string[]
  illegalCount: number
  mode?: PlayMode
  elo?: number
  adaptive?: boolean
  appliedOutcome?: Outcome | null
}

export type GameOptions = {
  mode?: PlayMode
  elo?: number
  adaptive?: boolean
}

function isColor(value: unknown): value is Color {
  return value === 'w' || value === 'b'
}

function isSquare(value: string): value is Square {
  return /^[a-h][1-8]$/.test(value)
}

export function pieceName(type: PieceSymbol): string {
  return PIECE_NAME[type]
}

export function materialCounts(chess: Chess): { w: number; b: number } {
  let w = 0
  let b = 0
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue
      const value = VALUE[piece.type]
      if (piece.color === 'w') w += value
      else b += value
    }
  }
  return { w, b }
}

export function capturedBy(chess: Chess): { w: PieceSymbol[]; b: PieceSymbol[] } {
  const taken: { w: PieceSymbol[]; b: PieceSymbol[] } = { w: [], b: [] }
  for (const move of chess.history({ verbose: true })) {
    if (!move.captured) continue
    taken[move.color].push(move.captured)
  }
  const order = 'qrbnp'
  const sort = (list: PieceSymbol[]) => list.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return { w: sort(taken.w), b: sort(taken.b) }
}

export function phaseOf(chess: Chess): Phase {
  const pieces = chess.board().flat().filter((piece) => piece != null)
  const ply = chess.history().length
  if (ply <= 16 && pieces.length >= 26) return 'opening'
  const officers = pieces.filter((piece) => piece.type !== 'p' && piece.type !== 'k')
  if (pieces.length <= 12 || officers.length <= 4) return 'endgame'
  return 'middlegame'
}

/** Full move number of the move that was just played. Uses the FEN clock, so loaded positions stay honest. */
export function fullmoveOfLast(chess: Chess): number {
  const playedBy: Color = chess.turn() === 'w' ? 'b' : 'w'
  const clock = chess.moveNumber()
  return playedBy === 'b' ? Math.max(1, clock - 1) : clock
}

export function classify(chess: Chess, willColor: Color): { status: GameStatus; reason: ResultReason } | null {
  if (chess.isCheckmate()) {
    const loser = chess.turn()
    return loser === willColor
      ? { status: 'nemesis-win', reason: 'checkmate' }
      : { status: 'will-win', reason: 'checkmate' }
  }
  if (chess.isStalemate()) return { status: 'draw', reason: 'stalemate' }
  if (chess.isThreefoldRepetition()) return { status: 'draw', reason: 'threefold' }
  if (chess.isDrawByFiftyMoves()) return { status: 'draw', reason: 'fifty' }
  if (chess.isInsufficientMaterial()) return { status: 'draw', reason: 'insufficient' }
  if (chess.isDraw()) return { status: 'draw', reason: 'other' }
  return null
}

function findHanging(chess: Chess, victimColor: Color): string | null {
  let best: { value: number; name: string } | null = null
  for (const move of chess.moves({ verbose: true })) {
    if (!move.isCapture() || !move.captured || move.isEnPassant()) continue
    const victim = VALUE[move.captured]
    const attacker = VALUE[move.piece]
    const defended = chess.isAttacked(move.to, victimColor)
    const hanging = (!defended && victim > attacker) || victim >= attacker + 3
    if (!hanging) continue
    if (!best || victim > best.value) best = { value: victim, name: pieceName(move.captured) }
  }
  return best?.name ?? null
}

function evalToCp(info: EvalInfo | null): number | null {
  if (!info) return null
  if (info.mate != null) {
    const sign = info.mate > 0 ? 1 : -1
    return sign * (100000 - Math.min(Math.abs(info.mate), 99))
  }
  return info.cp
}

function castleRookSquares(move: Move): { from: Square; to: Square } | null {
  if (!move.isKingsideCastle() && !move.isQueensideCastle()) return null
  const rank = move.from[1] ?? '1'
  if (move.isKingsideCastle()) return { from: `h${rank}` as Square, to: `f${rank}` as Square }
  return { from: `a${rank}` as Square, to: `d${rank}` as Square }
}

export { castleRookSquares }

export class Session {
  readonly chess: Chess
  readonly willColor: Color
  orientation: Color
  speeches: Speech[]
  status: GameStatus
  resultReason: ResultReason | null
  lastEval: EvalInfo | null
  usedLines: string[]
  illegalCount: number
  mode: PlayMode
  elo: number
  adaptive: boolean
  appliedOutcome: Outcome | null
  /** Root position when the game was not started from the standard array. Omitted for normal games. */
  setupFen: string | null

  private constructor(chess: Chess, willColor: Color, orientation: Color, options: GameOptions = {}) {
    this.chess = chess
    this.willColor = willColor
    this.orientation = orientation
    this.speeches = []
    this.status = 'playing'
    this.resultReason = null
    this.lastEval = null
    this.usedLines = []
    this.illegalCount = 0
    this.mode = options.mode ?? 'training'
    this.elo = options.elo ?? 1900
    this.adaptive = options.adaptive !== false
    this.appliedOutcome = null
    this.setupFen = null
  }

  static create(willColor: Color, options: GameOptions = {}): Session {
    return new Session(new Chess(), willColor, willColor, options)
  }

  profile(): StrengthProfile {
    return { mode: this.mode, elo: this.elo, adaptive: this.adaptive }
  }

  /** Build a position for tests and for a saved game that names a root FEN. */
  static at(fen: string, willColor: Color): Session {
    const session = new Session(new Chess(fen), willColor, willColor)
    session.setupFen = fen
    session.finishIfOver(null)
    return session
  }

  static fromJSON(raw: unknown): Session | null {
    if (!raw || typeof raw !== 'object') return null
    const data = raw as Partial<Saved>
    if ((data.v !== 1 && data.v !== 2) || !Array.isArray(data.sans) || !isColor(data.willColor)) return null
    if (!isColor(data.orientation)) return null
    try {
      const chess = new Chess()
      if (typeof data.setupFen === 'string' && data.setupFen.length > 0) chess.load(data.setupFen)
      for (const san of data.sans) {
        if (typeof san !== 'string') return null
        chess.move(san)
      }
      const session = new Session(chess, data.willColor, data.orientation, {
        mode: data.mode === 'full' || data.mode === 'training' ? data.mode : data.v === 1 ? 'full' : 'training',
        elo: typeof data.elo === 'number' ? data.elo : 1900,
        adaptive: data.adaptive !== false,
      })
      session.appliedOutcome = data.appliedOutcome === 'w' || data.appliedOutcome === 'l' || data.appliedOutcome === 'd' ? data.appliedOutcome : null
      session.setupFen = typeof data.setupFen === 'string' ? data.setupFen : null
      session.speeches = Array.isArray(data.speeches)
        ? data.speeches.filter(
            (item): item is Speech =>
              !!item &&
              typeof item === 'object' &&
              (item.kind === 'move' || item.kind === 'note') &&
              typeof item.text === 'string' &&
              (item.ply === undefined || typeof item.ply === 'number'),
          )
        : []
      session.usedLines = Array.isArray(data.usedLines) ? data.usedLines.filter((line) => typeof line === 'string') : []
      session.illegalCount = typeof data.illegalCount === 'number' ? data.illegalCount : 0
      session.lastEval =
        data.lastEval && typeof data.lastEval === 'object'
          ? {
              cp: typeof data.lastEval.cp === 'number' ? data.lastEval.cp : null,
              mate: typeof data.lastEval.mate === 'number' ? data.lastEval.mate : null,
            }
          : null
      const over = classify(chess, data.willColor)
      if (data.status === 'resign') {
        session.status = 'resign'
        session.resultReason = 'resign'
      } else if (over) {
        session.status = over.status
        session.resultReason = over.reason
      } else if (data.status === 'playing') {
        session.status = 'playing'
        session.resultReason = null
      } else {
        return null
      }
      return session
    } catch {
      return null
    }
  }

  toJSON(): Saved {
    return {
      v: 2,
      sans: this.chess.history(),
      setupFen: this.setupFen,
      willColor: this.willColor,
      orientation: this.orientation,
      speeches: this.speeches,
      status: this.status,
      resultReason: this.resultReason,
      lastEval: this.lastEval,
      usedLines: this.usedLines.slice(-80),
      illegalCount: this.illegalCount,
      mode: this.mode,
      elo: this.elo,
      adaptive: this.adaptive,
      appliedOutcome: this.appliedOutcome,
    }
  }

  fen(): string {
    return this.chess.fen()
  }

  turn(): Color {
    return this.chess.turn()
  }

  flip(): void {
    this.orientation = this.orientation === 'w' ? 'b' : 'w'
  }

  nemesisColor(): Color {
    return this.willColor === 'w' ? 'b' : 'w'
  }

  materialDelta(): number {
    const counts = materialCounts(this.chess)
    const nemesis = this.nemesisColor() === 'w' ? counts.w : counts.b
    const will = this.willColor === 'w' ? counts.w : counts.b
    return nemesis - will
  }

  tryWillMove(from: string, to: string, promotion?: string): TryResult {
    if (this.status !== 'playing') return { ok: false, reason: 'over' }
    if (this.chess.turn() !== this.willColor) return { ok: false, reason: 'busy' }
    if (!isSquare(from) || !isSquare(to)) return this.illegal()
    const candidates = this.chess.moves({ square: from, verbose: true }).filter((move) => move.to === to)
    if (candidates.length === 0) return this.illegal()
    const needsPromotion = candidates.some((move) => move.promotion)
    if (needsPromotion && !promotion) return { ok: false, reason: 'promotion' }
    const chosen = promotion ? candidates.find((move) => move.promotion === promotion) : candidates[0]
    if (!chosen) return this.illegal()
    const move = this.chess.move({ from, to, promotion: promotion as PieceSymbol | undefined })
    this.finishIfOver(null)
    return { ok: true, move }
  }

  /**
   * Apply a UCI move for NEMESIS. Throws if the move is illegal, so the UI never
   * puts an illegal engine move on the board.
   */
  applyUci(uci: string, evalInfo: EvalInfo, rng: () => number = Math.random): { move: Move; speech: string } {
    if (this.status !== 'playing') throw new Error('game is over')
    if (this.chess.turn() === this.willColor) throw new Error('not NEMESIS to move')
    const from = uci.slice(0, 2)
    const to = uci.slice(2, 4)
    const promotion = uci[4]
    if (!isSquare(from) || !isSquare(to)) throw new Error(`bad uci ${uci}`)
    const legal = this.chess
      .moves({ verbose: true })
      .some((move) => move.from === from && move.to === to && (promotion ? move.promotion === promotion : !move.promotion))
    if (!legal) throw new Error(`illegal engine move ${uci}`)

    const hanging = findHanging(this.chess, this.willColor)
    const previous = this.chess.history({ verbose: true }).at(-1)
    const prevCp = evalToCp(this.lastEval)
    const move = this.chess.move({
      from,
      to,
      promotion: promotion as PieceSymbol | undefined,
    })
    const nextCp = evalToCp(evalInfo)
    const swing = prevCp != null && nextCp != null ? nextCp - prevCp : 0
    this.lastEval = evalInfo
    const speech = this.narrateNemesis(move, evalInfo, hanging, previous, swing, rng)
    this.speeches.push({ kind: 'move', text: speech, ply: this.chess.history().length })
    this.finishIfOver(move)
    return { move, speech }
  }

  resign(): string {
    if (this.status !== 'playing') return this.speeches.at(-1)?.text ?? composeResign()
    this.status = 'resign'
    this.resultReason = 'resign'
    const text = composeResign()
    this.speeches.push({ kind: 'note', text, ply: this.chess.history().length })
    return text
  }

  /** Training takeback. Returns the outcome that should be removed from the record, if one was already counted. */
  takeback(): { ok: true; reversed: Outcome | null } | { ok: false } {
    if (this.mode !== 'training') return { ok: false }
    const history = this.chess.history()
    if (history.length === 0) return { ok: false }
    const plies = this.chess.turn() === this.willColor ? Math.min(2, history.length) : 1
    for (let index = 0; index < plies; index += 1) this.chess.undo()
    const ply = this.chess.history().length
    this.speeches = this.speeches.filter((speech) => (speech.ply ?? 0) <= ply)
    this.lastEval = null
    const reversed = this.appliedOutcome
    this.appliedOutcome = null
    this.status = 'playing'
    this.resultReason = null
    const over = classify(this.chess, this.willColor)
    if (over) {
      this.status = over.status
      this.resultReason = over.reason
    }
    return { ok: true, reversed }
  }

  private illegal(): TryResult {
    const text = composeIllegal(this.illegalCount)
    this.illegalCount += 1
    this.speeches.push({ kind: 'note', text, ply: this.chess.history().length })
    return { ok: false, reason: 'illegal', speech: text }
  }

  private narrateNemesis(
    move: Move,
    evalInfo: EvalInfo,
    hanging: string | null,
    previous: Move | undefined,
    swingCp: number,
    rng: () => number,
  ): string {
    const over = classify(this.chess, this.willColor)
    const fullmove = fullmoveOfLast(this.chess)
    const nemesisMoves = this.chess.history({ verbose: true }).filter((item) => item.color === this.nemesisColor())
    const nemesisMoveIndex = Math.max(0, nemesisMoves.length - 1)
    if (over?.status === 'nemesis-win') {
      this.status = 'nemesis-win'
      this.resultReason = 'checkmate'
      return composeCheckmate({ fullmove, san: move.san, nemesisMoveIndex }, rng)
    }
    if (over?.status === 'draw') {
      this.status = 'draw'
      this.resultReason = over.reason
      return composeDraw(over.reason as DrawReason, { fullmove, san: move.san })
    }
    const delta = this.materialDelta()
    const recent = new Set(this.usedLines)
    const ctx: SpeechContext = {
      fullmove,
      san: move.san,
      nemesisMoveIndex,
      phase: phaseOf(this.chess),
      opening: detectOpening(this.chess.history()),
      gaveCheck: this.chess.isCheck(),
      mateIn: evalInfo.mate != null && evalInfo.mate > 1 ? evalInfo.mate : null,
      captured: move.captured ? pieceName(move.captured) : null,
      willCaptured: previous && previous.color === this.willColor && previous.captured ? pieceName(previous.captured) : null,
      hung: hanging,
      willBlundered: swingCp >= 150,
      willPlayedWell: swingCp <= -120,
      nemesisCastled: move.isKingsideCastle() || move.isQueensideCastle(),
      willCastled: Boolean(
        previous && previous.color === this.willColor && (previous.isKingsideCastle() || previous.isQueensideCastle()),
      ),
      promotion: move.isPromotion(),
      enPassant: move.isEnPassant(),
      materialDelta: delta,
      materialLabel: delta === 0 ? 'even material' : delta > 0 ? `me ahead by ${delta}` : `you ahead by ${-delta}`,
      evalDrop: swingCp / 100,
      recent,
      training: this.mode === 'training',
    }
    const text = composeMoveSpeech(ctx, rng)
    for (const line of recent) {
      if (!this.usedLines.includes(line)) this.usedLines.push(line)
    }
    if (this.usedLines.length > 80) this.usedLines.splice(0, this.usedLines.length - 80)
    return text
  }

  private finishIfOver(nemesisMove: Move | null): void {
    if (this.status === 'resign' || this.status === 'nemesis-win') return
    const over = classify(this.chess, this.willColor)
    if (!over) return
    if (this.status === over.status && this.speeches.length > 0) return
    this.status = over.status
    this.resultReason = over.reason
    if (nemesisMove) return
    const text =
      over.status === 'will-win'
        ? composeWillWin(this.mode === 'training')
        : over.status === 'draw'
          ? composeDraw(over.reason as DrawReason)
          : composeCheckmate({
              fullmove: fullmoveOfLast(this.chess),
              san: this.chess.history().at(-1) ?? 'mate',
              nemesisMoveIndex: 0,
            })
    if (this.speeches.at(-1)?.text !== text) {
      this.speeches.push({ kind: over.status === 'nemesis-win' ? 'move' : 'note', text, ply: this.chess.history().length })
    }
  }
}
