export const ELO_MIN = 1500
export const ELO_MAX = 2400
export const ELO_STEP = 50
export const ELO_DEFAULT = 1900

export type PlayMode = 'training' | 'full'

export type StrengthProfile = {
  mode: PlayMode
  elo: number
  adaptive: boolean
}

export function clampElo(value: number): number {
  if (!Number.isFinite(value)) return ELO_DEFAULT
  const stepped = Math.round(value / ELO_STEP) * ELO_STEP
  return Math.min(ELO_MAX, Math.max(ELO_MIN, stepped))
}

/** Half a second to a second, so a training move does not feel instant. */
export function trainingMoveTime(rng: () => number = Math.random): number {
  return 500 + Math.floor(rng() * 501)
}

/**
 * The lite single-threaded build advertises UCI_Elo (1320–3190) and changes its
 * move choice when UCI_LimitStrength is on. Full Nemesis turns that limit off.
 */
export function strengthCommands(profile: Pick<StrengthProfile, 'mode' | 'elo'>): string[] {
  if (profile.mode === 'full') {
    return ['setoption name UCI_LimitStrength value false', 'setoption name Skill Level value 20']
  }
  return ['setoption name UCI_LimitStrength value true', `setoption name UCI_Elo value ${clampElo(profile.elo)}`]
}
