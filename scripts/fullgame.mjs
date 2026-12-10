import { createRequire } from 'node:module'
import { Chess } from 'chess.js'

const require = createRequire(import.meta.url)
const initEngine = require('stockfish')

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function resultOf(chess) {
  if (chess.isCheckmate()) return 'checkmate'
  if (chess.isStalemate()) return 'stalemate'
  if (chess.isThreefoldRepetition()) return 'threefold'
  if (chess.isDrawByFiftyMoves()) return 'fifty'
  if (chess.isInsufficientMaterial()) return 'insufficient'
  if (chess.isDraw()) return 'draw'
  return null
}

function uciOf(move) {
  return `${move.from}${move.to}${move.promotion ?? ''}`
}

const lines = []
const engine = initEngine('lite-single')
engine.listener = (line) => lines.push(line)

function send(command) {
  engine.processCommand(command)
}

function waitFor(predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const index = lines.findIndex(predicate)
      if (index >= 0) {
        const line = lines[index]
        lines.splice(0, index + 1)
        clearInterval(timer)
        resolve(line)
        return
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        reject(new Error('engine timed out'))
      }
    }, 15)
  })
}

async function boot() {
  send('uci')
  await waitFor((line) => line === 'uciok', 20000)
  send('setoption name Skill Level value 20')
  send('setoption name UCI_LimitStrength value false')
  send('isready')
  await waitFor((line) => line === 'readyok', 20000)
}

async function bestMove(fen, moveTimeMs) {
  lines.length = 0
  send(`position fen ${fen}`)
  send(`go movetime ${moveTimeMs}`)
  const line = await waitFor((item) => item.startsWith('bestmove '), moveTimeMs + 15000)
  const uci = line.split(/\s+/)[1]
  if (!uci || uci === '(none)') throw new Error(`no move from ${fen}`)
  return uci
}

const rand = mulberry32(20261210)
const chess = new Chess()
const played = []
let enginePlies = 0

while (!chess.isGameOver() && played.length < 240) {
  if (chess.turn() === 'w') {
    const legal = chess.moves({ verbose: true })
    const choice = legal[Math.floor(rand() * legal.length)]
    chess.move(choice.san)
    played.push(choice.san)
  } else {
    const fen = chess.fen()
    const legal = new Set(chess.moves({ verbose: true }).map(uciOf))
    const uci = await bestMove(fen, 60)
    if (!legal.has(uci)) {
      console.error('Illegal engine move', uci, 'in', [...legal].join(' '), 'fen', fen)
      process.exit(1)
    }
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    if (!move) {
      console.error('chess.js rejected engine move', uci)
      process.exit(1)
    }
    played.push(move.san)
    enginePlies += 1
  }
}

const reason = resultOf(chess)
if (!reason) {
  console.error('Game did not end', chess.fen(), played.join(' '))
  process.exit(1)
}

const mateFen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2'
const mateMove = await bestMove(mateFen, 200)
const mateGame = new Chess(mateFen)
if (mateMove !== 'd8h4') {
  console.error('Expected fool mate move d8h4, got', mateMove)
  process.exit(1)
}
mateGame.move({ from: 'd8', to: 'h4' })
if (!mateGame.isCheckmate()) {
  console.error('Fool mate was not checkmate')
  process.exit(1)
}

console.log(
  JSON.stringify(
    {
      plies: played.length,
      enginePlies,
      result: reason,
      checkmate: chess.isCheckmate(),
      draw: chess.isDraw(),
      mateInOne: mateMove,
      pgn: played.join(' '),
    },
    null,
    2,
  ),
)
process.exit(0)
