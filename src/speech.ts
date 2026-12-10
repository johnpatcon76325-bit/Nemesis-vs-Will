import {
  BLUNDER,
  CHECK,
  DRAW_FIFTY,
  DRAW_INSUFFICIENT,
  DRAW_OTHER,
  DRAW_STALEMATE,
  DRAW_THREEFOLD,
  ENDGAME,
  EN_PASSANT,
  EVAL_DROP,
  GENERAL,
  HUNG,
  ILLEGAL,
  KNEEL,
  LOSING,
  MATE_FOLLOW,
  MATE_LEAD,
  MATE_THREAT,
  MIDDLEGAME,
  NEMESIS_CAPTURE,
  NEMESIS_CASTLE,
  OPENING,
  PROMOTION,
  QUIET,
  RESIGN_LINES,
  SIGNATURES,
  TRAINING_WINS,
  WILL_CAPTURE,
  WILL_CASTLE,
  WILL_GOOD,
  WILL_WINS,
  WINNING,
} from './lines'
import type { DrawReason } from './types'

export type Phase = 'opening' | 'middlegame' | 'endgame'

export type SpeechContext = {
  fullmove: number
  san: string
  nemesisMoveIndex: number
  phase: Phase
  opening: string | null
  gaveCheck: boolean
  mateIn: number | null
  captured: string | null
  willCaptured: string | null
  hung: string | null
  willBlundered: boolean
  willPlayedWell: boolean
  nemesisCastled: boolean
  willCastled: boolean
  promotion: boolean
  enPassant: boolean
  materialDelta: number
  materialLabel: string
  /** Pawns gained by NEMESIS since the previous search. Positive means Will got worse. */
  evalDrop: number
  recent: Set<string>
  training: boolean
}

export type LeadTopic =
  | 'mate'
  | 'promotion'
  | 'ep'
  | 'castle'
  | 'willcastle'
  | 'check'
  | 'hung'
  | 'blunder'
  | 'capture'
  | 'willcap'
  | 'eval'
  | 'good'
  | 'winning'
  | 'losing'
  | 'opening'
  | 'endgame'
  | 'mid'
  | 'quiet'

function fill(line: string, ctx: SpeechContext): string | null {
  if (line.includes('{opening}') && !ctx.opening) return null
  if (line.includes('{hung}') && !ctx.hung) return null
  if (line.includes('{captured}') && !ctx.captured) return null
  if (line.includes('{willcap}') && !ctx.willCaptured) return null
  return line
    .replaceAll('{san}', ctx.san)
    .replaceAll('{opening}', ctx.opening ?? '')
    .replaceAll('{hung}', ctx.hung ?? 'piece')
    .replaceAll('{captured}', ctx.captured ?? 'piece')
    .replaceAll('{willcap}', ctx.willCaptured ?? 'piece')
    .replaceAll('{mat}', ctx.materialLabel)
    .replaceAll('{ahead}', String(Math.abs(ctx.materialDelta)))
}

function pick(lines: string[], rng: () => number, recent: Set<string>): string {
  const fresh = lines.filter((line) => !recent.has(line))
  const pool = fresh.length > 0 ? fresh : lines
  const choice = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))] ?? lines[0] ?? ''
  recent.add(choice)
  return choice
}

function ready(lines: readonly string[], ctx: SpeechContext): string[] {
  return lines.map((line) => fill(line, ctx)).filter((line): line is string => Boolean(line))
}

export function leadTopic(ctx: SpeechContext): LeadTopic {
  if (ctx.mateIn != null && ctx.mateIn > 0) return 'mate'
  if (ctx.promotion) return 'promotion'
  if (ctx.enPassant) return 'ep'
  if (ctx.nemesisCastled) return 'castle'
  if (ctx.willCastled) return 'willcastle'
  if (ctx.gaveCheck) return 'check'
  if (ctx.hung) return 'hung'
  if (ctx.willBlundered) return 'blunder'
  if (ctx.captured) return 'capture'
  if (ctx.willCaptured) return 'willcap'
  if (ctx.evalDrop >= 1.2) return 'eval'
  if (ctx.willPlayedWell) return 'good'
  if (ctx.materialDelta <= -2) return 'losing'
  if (ctx.materialDelta >= 2) return 'winning'
  if (ctx.phase === 'opening') return 'opening'
  if (ctx.phase === 'endgame') return 'endgame'
  return 'mid'
}

function leadPool(ctx: SpeechContext): readonly string[] {
  switch (leadTopic(ctx)) {
    case 'mate':
      return MATE_THREAT
    case 'promotion':
      return PROMOTION
    case 'ep':
      return EN_PASSANT
    case 'castle':
      return NEMESIS_CASTLE
    case 'willcastle':
      return WILL_CASTLE
    case 'check':
      return CHECK
    case 'hung':
      return HUNG
    case 'blunder':
      return BLUNDER
    case 'capture':
      return NEMESIS_CAPTURE
    case 'willcap':
      return WILL_CAPTURE
    case 'eval':
      return EVAL_DROP
    case 'good':
      return WILL_GOOD
    case 'losing':
      return LOSING
    case 'winning':
      return WINNING
    case 'opening':
      return OPENING
    case 'endgame':
      return ENDGAME
    default:
      return MIDDLEGAME
  }
}

function makeCoda(ctx: SpeechContext, topic: LeadTopic): string | null {
  if (topic !== 'mate' && ctx.mateIn != null && ctx.mateIn > 1) {
    return `Mate in ${ctx.mateIn}. I have already counted the ways you can squirm.`
  }
  if (topic !== 'check' && ctx.gaveCheck) return 'That is check. The king is the conversation now.'
  if (topic !== 'hung' && ctx.hung) return `Your ${ctx.hung} is loose. I am already reaching for it.`
  if (topic !== 'winning' && ctx.materialDelta >= 2) {
    return `Material: I lead by ${ctx.materialDelta}. A comfortable cushion for what comes next.`
  }
  if (topic !== 'losing' && ctx.materialDelta <= -2) {
    return `Material: you hold ${-ctx.materialDelta} more wood, and none of the understanding.`
  }
  if (topic !== 'eval' && Math.abs(ctx.evalDrop) >= 1.5) {
    const way = ctx.evalDrop > 0 ? 'toward me' : 'against me'
    return `The evaluation slid ${way} by about ${Math.abs(ctx.evalDrop).toFixed(1)} pawns.`
  }
  return null
}

export function composeMoveSpeech(ctx: SpeechContext, rng: () => number = Math.random): string {
  const header = `**Move ${ctx.fullmove}: ${ctx.san}**`
  const topic = leadTopic(ctx)
  const leads = ready(leadPool(ctx), ctx)
  const general = ready(GENERAL, ctx)
  const quiet = ready(QUIET, ctx)
  const lead = pick(leads.length > 0 ? leads : general, rng, ctx.recent)
  const followPool = [...general, ...quiet].filter((line) => line !== lead)
  const follow = pick(followPool.length > 0 ? followPool : general, rng, ctx.recent)
  const sentences = [lead, follow]
  if (ctx.nemesisMoveIndex % 2 === 0) {
    const signature = SIGNATURES[Math.floor(ctx.nemesisMoveIndex / 2) % SIGNATURES.length] ?? SIGNATURES[0]
    if (!sentences.includes(signature)) sentences.push(signature)
  }
  if (sentences.length < 4) {
    const coda = makeCoda(ctx, topic)
    if (coda && !sentences.includes(coda)) sentences.push(coda)
  }
  const body = sentences.slice(0, 4)
  const tip = coachingTip(ctx)
  if (tip) body.push(tip)
  return [header, ...body].join('\n')
}

export function coachingTip(ctx: SpeechContext): string | null {
  if (!ctx.training || (!ctx.willBlundered && !ctx.hung)) return null
  if (ctx.hung) {
    return `Tip: your ${ctx.hung} was loose. See what attacks it before you move something else.`
  }
  if (ctx.evalDrop >= 1.5) {
    return `Tip: that cost about ${ctx.evalDrop.toFixed(1)} pawns. Look for checks, captures, and loose pieces first.`
  }
  return 'Tip: that move made the position worse. Recheck the square you left behind.'
}

export function composeCheckmate(ctx: Pick<SpeechContext, 'fullmove' | 'san' | 'nemesisMoveIndex'>, rng: () => number = Math.random): string {
  const header = `**Move ${ctx.fullmove}: ${ctx.san}**`
  const lead = MATE_LEAD[Math.min(MATE_LEAD.length - 1, Math.floor(rng() * MATE_LEAD.length))] ?? MATE_LEAD[0]
  const sentences = [lead]
  if (ctx.nemesisMoveIndex % 2 === 0) {
    const signature = SIGNATURES[Math.floor(ctx.nemesisMoveIndex / 2) % SIGNATURES.length] ?? SIGNATURES[0]
    sentences.push(signature)
  } else {
    const follow = MATE_FOLLOW[Math.min(MATE_FOLLOW.length - 1, Math.floor(rng() * MATE_FOLLOW.length))] ?? MATE_FOLLOW[0]
    sentences.push(follow)
  }
  sentences.push(KNEEL)
  return [header, ...sentences.slice(0, 4)].join('\n')
}

export function composeResign(): string {
  return [...RESIGN_LINES.slice(0, 2), KNEEL].join('\n')
}

export function composeDraw(reason: DrawReason, move?: { fullmove: number; san: string }): string {
  const lines =
    reason === 'stalemate'
      ? DRAW_STALEMATE
      : reason === 'threefold'
        ? DRAW_THREEFOLD
        : reason === 'fifty'
          ? DRAW_FIFTY
          : reason === 'insufficient'
            ? DRAW_INSUFFICIENT
            : DRAW_OTHER
  const header = move ? `**Move ${move.fullmove}: ${move.san}**\n` : ''
  return header + lines.join('\n')
}

export function composeWillWin(training = false): string {
  const lines = training ? TRAINING_WINS : WILL_WINS
  return lines.slice(0, 3).join('\n')
}

export function composeIllegal(attempt: number): string {
  const first = ILLEGAL[attempt % ILLEGAL.length] ?? ILLEGAL[0]
  const second = ILLEGAL[(attempt + 3) % ILLEGAL.length] ?? ILLEGAL[1]
  return first === second ? first : `${first}\n${second}`
}

export function sentenceBody(speech: string): string[] {
  return speech
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('**Move '))
}
