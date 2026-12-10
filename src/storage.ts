import { SETTINGS_KEY, STORAGE_KEY } from './config'
import { defaultProgress, normalizeProgress, type Progress } from './record'
import { Session } from './session'

export type Settings = Progress & { muted: boolean }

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

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const data = raw ? (JSON.parse(raw) as Partial<Settings>) : {}
    return { ...normalizeProgress(data), muted: Boolean(data.muted) }
  } catch {
    return { ...defaultProgress(), muted: false }
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* ignore */
  }
}

export function loadMuted(): boolean {
  return loadSettings().muted
}

export function saveMuted(muted: boolean): void {
  const settings = loadSettings()
  settings.muted = muted
  saveSettings(settings)
}
