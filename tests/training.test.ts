import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { applyOutcome, defaultProgress, undoOutcome } from '../src/record'
import { findMistakes } from '../src/review'
import { Session } from '../src/session'
import { composeMoveSpeech, composeWillWin, type SpeechContext } from '../src/speech'
import { clampElo, strengthCommands, trainingMoveTime } from '../src/strength'
import { KNEEL } from '../src/lines'

const quiet = { cp: 10, mate: null }

function ctx(over: Partial<SpeechContext> = {}): SpeechContext {
  return {
    fullmove: 2,
    san: 'Ke2',
    nemesisMoveIndex: 1,
    phase: 'opening',
    opening: null,
    gaveCheck: false,
    mateIn: null,
    captured: null,
    willCaptured: null,
    hung: null,
    willBlundered: true,
    willPlayedWell: false,
    nemesisCastled: false,
    willCastled: false,
    promotion: false,
    enPassant: false,
    materialDelta: 0,
    materialLabel: 'even material',
    evalDrop: 2.4,
    recent: new Set(),
    training: true,
    ...over,
  }
}

describe('training strength', () => {
  it('clamps Elo and emits UCI_Elo commands', () => {
    expect(clampElo(1800)).toBe(1800)
    expect(clampElo(1490)).toBe(1500)
    expect(clampElo(2600)).toBe(2400)
    expect(strengthCommands({ mode: 'training', elo: 1900 })).toEqual([
      'setoption name UCI_LimitStrength value true',
      'setoption name UCI_Elo value 1900',
    ])
    expect(strengthCommands({ mode: 'full', elo: 1900 })[0]).toBe('setoption name UCI_LimitStrength value false')
  })

  it('keeps training think time between half a second and a second', () => {
    for (let index = 0; index < 20; index += 1) {
      const time = trainingMoveTime(() => index / 20)
      expect(time).toBeGreaterThanOrEqual(500)
      expect(time).toBeLessThanOrEqual(1000)
    }
  })

  it('adapts Elo and the scoreline, and can undo that', () => {
    const start = defaultProgress()
    const won = applyOutcome(start, 'training', 'w', true)
    expect(won.trainingElo).toBe(1950)
    expect(won.record.training.w).toBe(1)
    const lost = applyOutcome(won, 'training', 'l', true)
    expect(lost.trainingElo).toBe(1900)
    expect(lost.record.training.l).toBe(1)
    const full = applyOutcome(lost, 'full', 'l', true)
    expect(full.trainingElo).toBe(1900)
    expect(full.record.full.l).toBe(1)
    const undone = undoOutcome(won, 'training', 'w', true)
    expect(undone.trainingElo).toBe(1900)
    expect(undone.record.training.w).toBe(0)
  })
})

describe('training help', () => {
  it('appends a coaching tip when Will blunders in training', () => {
    const speech = composeMoveSpeech(ctx(), () => 0)
    expect(speech.startsWith('**Move 2: Ke2**')).toBe(true)
    expect(speech).toContain('Tip:')
    expect(speech).toContain('2.4')
    const full = composeMoveSpeech(ctx({ training: false }), () => 0)
    expect(full).not.toContain('Tip:')
  })

  it('is furious, not kneeling, when Will wins a training game', () => {
    const speech = composeWillWin(true)
    expect(speech.toLowerCase()).toMatch(/furious|won/)
    expect(speech.includes(KNEEL)).toBe(false)
  })

  it('takes back the last two plies in training', () => {
    const session = Session.create('w', { mode: 'training', elo: 1900 })
    session.tryWillMove('e2', 'e4')
    session.applyUci('e7e5', quiet)
    const start = new Chess().fen()
    const undone = session.takeback()
    expect(undone.ok).toBe(true)
    expect(session.fen()).toBe(start)
    expect(session.speeches).toHaveLength(0)
    expect(session.status).toBe('playing')
  })

  it('lists the worst eval drops', async () => {
    const session = Session.create('w', { mode: 'training' })
    session.tryWillMove('e2', 'e4')
    session.applyUci('e7e5', quiet)
    session.tryWillMove('e1', 'e2')
    session.applyUci('d7d5', quiet)
    const mistakes = await findMistakes(session, async (fen) => {
      if (fen.includes('4P3') && fen.includes(' w ')) return { bestmove: 'g1f3', cp: 30, mate: null }
      if (fen.includes('K3') || fen.split(' ')[1] === 'b') return { bestmove: 'd7d5', cp: 180, mate: null }
      return { bestmove: 'e2e4', cp: 20, mate: null }
    })
    expect(mistakes.length).toBeGreaterThan(0)
    expect(mistakes[0]?.better).toBeTruthy()
    expect(mistakes[0]?.dropPawns).toBeGreaterThan(0)
  })
})
