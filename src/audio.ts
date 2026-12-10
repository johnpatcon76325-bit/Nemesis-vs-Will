let context: AudioContext | null = null

export function playMoveSound(capture: boolean, muted: boolean): void {
  if (muted) return
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return
  try {
    context ??= new AudioCtx()
    const now = context.currentTime
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'triangle'
    oscillator.frequency.setValueAtTime(capture ? 196 : 520, now)
    oscillator.frequency.exponentialRampToValueAtTime(capture ? 140 : 360, now + 0.07)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.03, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(now)
    oscillator.stop(now + 0.1)
  } catch {
    /* Audio is garnish. */
  }
}
