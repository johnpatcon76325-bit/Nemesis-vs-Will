import { asset, ENGINE, skillCommand } from './config'
import { strengthCommands, type StrengthProfile } from './strength'
import type { EvalInfo } from './types'

export class SearchCancelled extends Error {
  constructor() {
    super('search cancelled')
    this.name = 'SearchCancelled'
  }
}

type Score = { cp: number | null; mate: number | null }

function parseScore(line: string): Score | null {
  if (!line.startsWith('info ') || !line.includes(' score ')) return null
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null
  const mate = / score mate (-?\d+)/.exec(line)
  if (mate) return { cp: null, mate: Number(mate[1]) }
  const cp = / score cp (-?\d+)/.exec(line)
  if (cp) return { cp: Number(cp[1]), mate: null }
  return null
}

export class Engine {
  private worker: Worker
  private buffer: string[] = []
  private wake: (() => void) | null = null
  private tail: Promise<void> = Promise.resolve()
  private ready: Promise<void>
  private searching = false
  private token = 0
  private failed: Error | null = null

  constructor() {
    const url = new URL(asset(ENGINE.worker), document.baseURI)
    this.worker = new Worker(url)
    this.worker.onmessage = (event: MessageEvent) => {
      const line = typeof event.data === 'string' ? event.data : ''
      if (!line) return
      this.buffer.push(line)
      this.wake?.()
    }
    this.worker.onerror = () => {
      this.failed = new Error('Stockfish failed to start')
      this.wake?.()
    }
    this.ready = this.enqueue(() => this.boot())
  }

  whenReady(): Promise<void> {
    return this.ready
  }

  go(fen: string, moveTimeMs: number = ENGINE.moveTimeMs): Promise<EvalInfo & { bestmove: string }> {
    return this.enqueue(() => this.search(fen, moveTimeMs))
  }

  /** Apply Training Elo or full strength. Safe to call between searches. */
  configure(profile: Pick<StrengthProfile, 'mode' | 'elo'>): Promise<void> {
    return this.enqueue(async () => {
      await this.drain()
      if (this.failed) throw this.failed
      for (const command of strengthCommands(profile)) this.send(command)
      await this.waitFor((line) => line === 'readyok', 15000, () => this.send('isready'))
    })
  }

  newGame(): Promise<void> {
    return this.enqueue(async () => {
      await this.drain()
      this.send('ucinewgame')
      await this.waitFor((line) => line === 'readyok', 15000, () => this.send('isready'))
    })
  }

  /** Stop the active search. The in-flight promise rejects with SearchCancelled. */
  cancel(): void {
    this.token += 1
    if (this.searching) this.send('stop')
    this.wake?.()
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn)
    this.tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private send(command: string): void {
    this.worker.postMessage(command)
  }

  private async boot(): Promise<void> {
    await this.waitFor((line) => line === 'uciok', 20000, () => this.send('uci'))
    this.send(skillCommand(ENGINE.skill))
    this.send('setoption name UCI_LimitStrength value false')
    this.send(`setoption name Hash value ${ENGINE.hashMb}`)
    await this.waitFor((line) => line === 'readyok', 20000, () => this.send('isready'))
  }

  private async search(fen: string, moveTimeMs: number): Promise<EvalInfo & { bestmove: string }> {
    await this.drain()
    if (this.failed) throw this.failed
    const myToken = this.token
    this.send(`position fen ${fen}`)
    this.searching = true
    let cp: number | null = null
    let mate: number | null = null
    try {
      const bestLine = await this.waitFor(
        (line) => {
          if (this.token === myToken) {
            const score = parseScore(line)
            if (score) {
              cp = score.cp
              mate = score.mate
            }
          }
          return line.startsWith('bestmove ')
        },
        moveTimeMs + 12000,
        () => this.send(`go movetime ${moveTimeMs}`),
      )
      if (this.token !== myToken) throw new SearchCancelled()
      const bestmove = bestLine.split(/\s+/)[1] ?? ''
      if (!bestmove || bestmove === '(none)') throw new Error('engine returned no move')
      return { bestmove, cp, mate }
    } finally {
      this.searching = false
    }
  }

  private async drain(): Promise<void> {
    if (!this.searching) return
    this.send('stop')
    try {
      await this.waitFor((line) => line.startsWith('bestmove '), 8000, () => undefined)
    } catch {
      /* The stopped search may already have delivered bestmove. */
    }
    this.searching = false
  }

  private waitFor(pred: (line: string) => boolean, timeoutMs: number, start: () => void): Promise<string> {
    const existing = this.take(pred)
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.wake = null
        reject(new Error('engine timed out'))
      }, timeoutMs)
      const arm = () => {
        if (this.failed) {
          window.clearTimeout(timer)
          this.wake = null
          reject(this.failed)
          return
        }
        const line = this.take(pred)
        if (!line) return
        window.clearTimeout(timer)
        this.wake = null
        resolve(line)
      }
      this.wake = arm
      start()
      arm()
    })
  }

  private take(pred: (line: string) => boolean): string | null {
    const index = this.buffer.findIndex(pred)
    if (index < 0) return null
    const line = this.buffer[index] ?? null
    this.buffer.splice(0, index + 1)
    return line
  }
}
