export type EvalInfo = {
  /** Centipawns from the side that was searching, or null when the score is mate. */
  cp: number | null
  /** Mate distance from the side that was searching. Positive means that side mates. */
  mate: number | null
}

export type SpeechKind = 'move' | 'note'

export type Speech = {
  kind: SpeechKind
  text: string
  /** Half-move count when the line was spoken, so takeback can drop it. */
  ply?: number
}

export type GameStatus = 'playing' | 'nemesis-win' | 'will-win' | 'draw' | 'resign'

export type DrawReason = 'stalemate' | 'threefold' | 'fifty' | 'insufficient' | 'other'

export type ResultReason = 'checkmate' | DrawReason | 'resign'
