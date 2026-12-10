import { Chess } from 'chess.js'
import type { Session } from './session'
import type { EvalInfo } from './types'

export type Mistake = {
  fullmove: number
  san: string
  dropPawns: number
  better: string
}

type Search = (fen: string) => Promise<EvalInfo & { bestmove: string }>

function sideCp(info: EvalInfo): number | null {
  if (info.mate != null) {
    const sign = info.mate > 0 ? 1 : -1
    return sign * (100000 - Math.min(Math.abs(info.mate), 99) * 50)
  }
  return info.cp
}

function sanFor(fen: string, uci: string): string {
  try {
    const chess = new Chess(fen)
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return move?.san ?? uci
  } catch {
    return uci
  }
}

/** Full-strength scores of Will's moves. Positive drop means the move made his position worse. */
export async function findMistakes(session: Session, search: Search): Promise<Mistake[]> {
  const moves = session.chess.history({ verbose: true })
  const found: Mistake[] = []
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index]
    if (!move || move.color !== session.willColor) continue
    const before = move.before
    const after = move.after
    const prior = await search(before)
    const later = await search(after)
    const beforeCp = sideCp(prior)
    const afterCp = sideCp(later)
    if (beforeCp == null || afterCp == null) continue
    const willAfter = -afterCp
    const drop = beforeCp - willAfter
    if (drop < 80) continue
    const better = sanFor(before, prior.bestmove)
    if (better === move.san) continue
    found.push({
      fullmove: Math.ceil((index + 1) / 2),
      san: move.san,
      dropPawns: Math.round(drop / 10) / 10,
      better,
    })
  }
  return found.sort((a, b) => b.dropPawns - a.dropPawns).slice(0, 3)
}
