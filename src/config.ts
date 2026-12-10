/** Browser engine defaults. Skill 20 is Stockfish's maximum; movetime stays inside 1–2s. */
export const ENGINE = {
  skill: 20,
  moveTimeMs: 1400,
  hashMb: 16,
  worker: 'engine/stockfish-19-lite-single.js',
} as const

export const STORAGE_KEY = 'will-vs-nemesis-game'
export const SETTINGS_KEY = 'will-vs-nemesis-settings'

export function skillCommand(level = ENGINE.skill): string {
  return `setoption name Skill Level value ${level}`
}

export function asset(path: string): string {
  const base = import.meta.env.BASE_URL || './'
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\//, '')}`
}
