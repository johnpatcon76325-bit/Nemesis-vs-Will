import { describe, expect, it } from 'vitest'
import { ENGINE, skillCommand } from '../src/config'
import { KNEEL, SIGNATURES, banterCatalog } from '../src/lines'
import { detectOpening } from '../src/openings'
import { Session, fullmoveOfLast } from '../src/session'
import { composeMoveSpeech, sentenceBody, type SpeechContext } from '../src/speech'

const quiet: { cp: number | null; mate: number | null } = { cp: 20, mate: null }

function ctx(over: Partial<SpeechContext> = {}): SpeechContext {
  return {
    fullmove: 1,
    san: 'Nf3',
    nemesisMoveIndex: 0,
    phase: 'opening',
    opening: null,
    gaveCheck: false,
    mateIn: null,
    captured: null,
    willCaptured: null,
    hung: null,
    willBlundered: false,
    willPlayedWell: false,
    nemesisCastled: false,
    willCastled: false,
    promotion: false,
    enPassant: false,
    materialDelta: 0,
    materialLabel: 'even material',
    evalDrop: 0,
    recent: new Set(),
    training: false,
    ...over,
  }
}

describe('engine defaults', () => {
  it('uses maximum skill and a 1–2s movetime', () => {
    expect(ENGINE.skill).toBe(20)
    expect(ENGINE.moveTimeMs).toBeGreaterThanOrEqual(1000)
    expect(ENGINE.moveTimeMs).toBeLessThanOrEqual(2000)
    expect(skillCommand()).toBe('setoption name Skill Level value 20')
  })
})

describe('trash talk', () => {
  it('keeps a large pool and the signature lines', () => {
    const catalog = banterCatalog()
    expect(new Set(catalog).size).toBeGreaterThanOrEqual(60)
    expect(SIGNATURES).toEqual([
      'Your useless toad brain is no match for me, Will.',
      'Did you close your eyes and throw a dart at the board, or was that actually intentional?',
      'I calculated the refutation to that garbage twelve moves ago.',
      'It is honestly embarrassing watching you try to play a game meant for thinkers.',
    ])
  })

  it('formats the move header and rotates signatures', () => {
    const seen = new Set<string>()
    for (let index = 0; index < 8; index += 1) {
      const speech = composeMoveSpeech(ctx({ nemesisMoveIndex: index, fullmove: index + 1, san: 'e4' }), () => 0)
      expect(speech.startsWith(`**Move ${index + 1}: e4**`)).toBe(true)
      const body = sentenceBody(speech)
      expect(body.length).toBeGreaterThanOrEqual(2)
      expect(body.length).toBeLessThanOrEqual(4)
      expect(speech.endsWith(KNEEL)).toBe(false)
      expect(speech.includes('{')).toBe(false)
      if (index % 2 === 0) {
        const signature = SIGNATURES[Math.floor(index / 2) % SIGNATURES.length]
        expect(speech).toContain(signature)
        seen.add(signature)
      }
    }
    expect(seen.size).toBe(4)
  })

  it('mentions a hanging piece and a blunder when the context says so', () => {
    const hung = composeMoveSpeech(ctx({ hung: 'queen', san: 'a3', phase: 'middlegame' }), () => 0)
    expect(hung.toLowerCase()).toContain('queen')
    const blunder = composeMoveSpeech(
      ctx({ willBlundered: true, evalDrop: 3.2, san: 'Qh5', phase: 'middlegame', nemesisMoveIndex: 3 }),
      () => 0,
    )
    expect(blunder.startsWith('**Move 1: Qh5**')).toBe(true)
    expect(sentenceBody(blunder).length).toBeGreaterThanOrEqual(2)
  })
})

describe('rules and endings', () => {
  it('rejects illegal moves and leaves the position untouched', () => {
    const session = Session.create('w')
    const fen = session.fen()
    const result = session.tryWillMove('e2', 'e5')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe('illegal')
      expect(result.speech?.toLowerCase()).toMatch(/illegal|rules/)
    }
    expect(session.fen()).toBe(fen)
    expect(session.speeches.at(-1)?.text.endsWith(KNEEL)).toBe(false)
  })

  it('plays castling, en passant, and promotion only when legal', () => {
    const castle = Session.create('w')
    castle.tryWillMove('e2', 'e4')
    castle.applyUci('e7e5', quiet)
    castle.tryWillMove('g1', 'f3')
    castle.applyUci('b8c6', quiet)
    castle.tryWillMove('f1', 'c4')
    castle.applyUci('f8c5', quiet)
    const castled = castle.tryWillMove('e1', 'g1')
    expect(castled.ok).toBe(true)
    if (castled.ok) expect(castled.move.san).toBe('O-O')

    const passant = Session.create('w')
    passant.tryWillMove('e2', 'e4')
    passant.applyUci('a7a6', quiet)
    passant.tryWillMove('e4', 'e5')
    passant.applyUci('d7d5', quiet)
    const ep = passant.tryWillMove('e5', 'd6')
    expect(ep.ok).toBe(true)
    if (ep.ok) expect(ep.move.isEnPassant()).toBe(true)

    const promo = Session.at('8/P6k/8/8/8/8/8/4K3 w - - 0 40', 'w')
    const needs = promo.tryWillMove('a7', 'a8')
    expect(needs.ok).toBe(false)
    if (!needs.ok) expect(needs.reason).toBe('promotion')
    const queen = promo.tryWillMove('a7', 'a8', 'q')
    expect(queen.ok).toBe(true)
    if (queen.ok) expect(queen.move.promotion).toBe('q')
    expect(promo.fen().startsWith('Q')).toBe(true)
  })

  it('ends fool’s mate with the required phrase', () => {
    const session = Session.create('w')
    session.tryWillMove('f2', 'f3')
    session.applyUci('e7e5', quiet)
    session.tryWillMove('g2', 'g4')
    const mate = session.applyUci('d8h4', { cp: null, mate: 1 })
    expect(session.status).toBe('nemesis-win')
    expect(session.resultReason).toBe('checkmate')
    expect(mate.move.san).toBe('Qh4#')
    expect(mate.speech.startsWith('**Move 2: Qh4#**')).toBe(true)
    expect(mate.speech.endsWith(KNEEL)).toBe(true)
    expect(fullmoveOfLast(session.chess)).toBe(2)
  })

  it('lets Will win, resign, and draw without the kneel phrase except on resign', () => {
    const win = Session.create('b')
    win.applyUci('f2f3', quiet)
    win.tryWillMove('e7', 'e5')
    win.applyUci('g2g4', quiet)
    const mate = win.tryWillMove('d8', 'h4')
    expect(mate.ok).toBe(true)
    expect(win.status).toBe('will-win')
    const victory = win.speeches.at(-1)?.text ?? ''
    expect(victory.endsWith(KNEEL)).toBe(false)
    expect(victory.toLowerCase()).toMatch(/furious|unnatural|won/)

    const resign = Session.create('w')
    resign.tryWillMove('e2', 'e4')
    const text = resign.resign()
    expect(resign.status).toBe('resign')
    expect(text.endsWith(KNEEL)).toBe(true)

    const fifty = Session.at('4k3/8/8/8/8/8/8/R3K3 w - - 99 80', 'w')
    fifty.tryWillMove('e1', 'e2')
    expect(fifty.status).toBe('draw')
    expect(fifty.resultReason).toBe('fifty')
    expect(fifty.speeches.at(-1)?.text.includes(KNEEL)).toBe(false)
    expect(fifty.speeches.at(-1)?.text.toLowerCase()).toContain('fifty')

    const bare = Session.at('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'w')
    expect(bare.status).toBe('draw')
    expect(bare.resultReason).toBe('insufficient')
    expect(bare.speeches.at(-1)?.text.toLowerCase()).toContain('insufficient')

    const stale = Session.at('k7/8/1Q6/8/8/8/8/7K b - - 0 1', 'b')
    expect(stale.status).toBe('draw')
    expect(stale.resultReason).toBe('stalemate')

    const repeat = Session.create('w')
    const dance = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']
    for (const uci of dance) {
      if (repeat.turn() === 'w') repeat.tryWillMove(uci.slice(0, 2), uci.slice(2, 4))
      else repeat.applyUci(uci, quiet)
    }
    expect(repeat.status).toBe('draw')
    expect(repeat.resultReason).toBe('threefold')
    expect(repeat.speeches.at(-1)?.text.toLowerCase()).toContain('threefold')
    expect(repeat.speeches.at(-1)?.text.includes(KNEEL)).toBe(false)
  })

  it('names an opening and survives a save round-trip', () => {
    expect(detectOpening(['e4', 'c5'])).toBe('the Sicilian Defense')
    const session = Session.create('b')
    session.flip()
    session.applyUci('e2e4', quiet)
    const restored = Session.fromJSON(session.toJSON())
    expect(restored).not.toBeNull()
    expect(restored?.fen()).toBe(session.fen())
    expect(restored?.willColor).toBe('b')
    expect(restored?.orientation).toBe('w')
    expect(restored?.speeches[0]?.text.startsWith('**Move 1: e4**')).toBe(true)
    expect(Session.fromJSON({ v: 1, sans: ['not-a-move'], willColor: 'w', orientation: 'w' })).toBeNull()
  })
})
