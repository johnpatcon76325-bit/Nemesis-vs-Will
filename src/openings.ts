/** Longest matching prefix wins. SAN must match chess.js output, including piece letters. */
const OPENINGS: { prefix: string[]; name: string }[] = [
  { prefix: ['e4'], name: "the King's pawn opening" },
  { prefix: ['e4', 'e5'], name: "the Open Game" },
  { prefix: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], name: 'the Ruy Lopez' },
  { prefix: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], name: 'the Italian Game' },
  { prefix: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], name: 'the Ruy Lopez' },
  { prefix: ['e4', 'e5', 'Nf3', 'Nf6'], name: 'the Petroff Defense' },
  { prefix: ['e4', 'e5', 'Bc4'], name: "the Bishop's Opening" },
  { prefix: ['e4', 'e5', 'f4'], name: "the King's Gambit" },
  { prefix: ['e4', 'c5'], name: 'the Sicilian Defense' },
  { prefix: ['e4', 'c5', 'Nf3', 'd6'], name: 'the Sicilian Najdorf or Dragon complex' },
  { prefix: ['e4', 'c5', 'Nf3', 'Nc6'], name: 'a classical Sicilian' },
  { prefix: ['e4', 'e6'], name: 'the French Defense' },
  { prefix: ['e4', 'c6'], name: 'the Caro-Kann Defense' },
  { prefix: ['e4', 'd5'], name: 'the Scandinavian Defense' },
  { prefix: ['e4', 'g6'], name: 'the Modern Defense' },
  { prefix: ['e4', 'd6'], name: 'the Pirc Defense' },
  { prefix: ['d4'], name: "the Queen's pawn opening" },
  { prefix: ['d4', 'd5'], name: "the Queen's Pawn Game" },
  { prefix: ['d4', 'd5', 'c4'], name: "the Queen's Gambit" },
  { prefix: ['d4', 'Nf6'], name: 'an Indian Defense' },
  { prefix: ['d4', 'Nf6', 'c4', 'g6'], name: "the King's Indian Defense" },
  { prefix: ['d4', 'Nf6', 'c4', 'e6'], name: 'a Nimzo-Indian or Queen\'s Indian setup' },
  { prefix: ['d4', 'f5'], name: 'the Dutch Defense' },
  { prefix: ['c4'], name: 'the English Opening' },
  { prefix: ['c4', 'e5'], name: 'the Reversed Sicilian' },
  { prefix: ['Nf3'], name: 'a Réti system' },
  { prefix: ['f4'], name: "Bird's Opening" },
]

export function detectOpening(sans: string[]): string | null {
  let best: string | null = null
  let bestLen = 0
  for (const opening of OPENINGS) {
    if (opening.prefix.length < bestLen || opening.prefix.length > sans.length) continue
    const matches = opening.prefix.every((san, index) => sans[index] === san)
    if (matches && opening.prefix.length > bestLen) {
      best = opening.name
      bestLen = opening.prefix.length
    }
  }
  return best
}
