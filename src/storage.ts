import { SETTINGS_KEY, STORAGE_KEY } from './config'
import { Session } from './session'

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return Session.fromJSON(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (!session) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(session.toJSON()))
  } catch {
    /* Private mode and full disks should not break the game. */
  }
}

export function loadMuted(): boolean {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return false
    const data = JSON.parse(raw) as { muted?: boolean }
    return Boolean(data.muted)
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ muted }))
  } catch {
    /* ignore */
  }
}
