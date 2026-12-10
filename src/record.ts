import { ELO_DEFAULT, ELO_MAX, ELO_MIN, clampElo, type PlayMode } from './strength'

export type Scoreline = { w: number; l: number; d: number }

export type Outcome = 'w' | 'l' | 'd'

export type Progress = {
  trainingElo: number
  adaptive: boolean
  record: Record<PlayMode, Scoreline>
}

export function emptyScore(): Scoreline {
  return { w: 0, l: 0, d: 0 }
}

export function defaultProgress(): Progress {
  return {
    trainingElo: ELO_DEFAULT,
    adaptive: true,
    record: { training: emptyScore(), full: emptyScore() },
  }
}

export function normalizeProgress(raw: Partial<Progress> | null | undefined): Progress {
  const base = defaultProgress()
  const record = raw?.record
  const line = (value: Partial<Scoreline> | undefined): Scoreline => ({
    w: numberOr(value?.w),
    l: numberOr(value?.l),
    d: numberOr(value?.d),
  })
  return {
    trainingElo: clampElo(typeof raw?.trainingElo === 'number' ? raw.trainingElo : base.trainingElo),
    adaptive: raw?.adaptive !== false,
    record: {
      training: line(record?.training),
      full: line(record?.full),
    },
  }
}

function numberOr(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function applyOutcome(progress: Progress, mode: PlayMode, outcome: Outcome, adaptive: boolean): Progress {
  const next = normalizeProgress(progress)
  next.record[mode][outcome] += 1
  if (mode === 'training' && adaptive && outcome !== 'd') {
    const delta = outcome === 'w' ? 50 : -50
    next.trainingElo = clampElo(Math.min(ELO_MAX, Math.max(ELO_MIN, next.trainingElo + delta)))
  }
  return next
}

export function undoOutcome(progress: Progress, mode: PlayMode, outcome: Outcome, adaptive: boolean): Progress {
  const next = normalizeProgress(progress)
  next.record[mode][outcome] = Math.max(0, next.record[mode][outcome] - 1)
  if (mode === 'training' && adaptive && outcome !== 'd') {
    const delta = outcome === 'w' ? -50 : 50
    next.trainingElo = clampElo(next.trainingElo + delta)
  }
  return next
}
