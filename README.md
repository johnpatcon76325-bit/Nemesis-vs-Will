# Will vs NEMESIS

A fully static chess app. Will plays a human game. NEMESIS is Stockfish 19, running in the browser, and it does not intend to be polite about the result.

No server, no account, no move leaves the machine. After the first load, a service worker keeps the built site playable offline.

## Play locally

Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually http://127.0.0.1:5173). Choose White or Black — White is selected by default — and sit down.

Other commands:

```bash
npm test          # rules, endings, and the trash-talk pool
npm run test:game # one full game: random moves vs Stockfish, every engine move checked
npm run build     # static files in dist/
npm run preview   # serve dist/ locally
```

## How a game works

- Rules, check, checkmate, stalemate, castling, en passant, promotion, threefold repetition, the fifty-move rule, and insufficient material are enforced by [chess.js](https://github.com/jhlywa/chess.js). Only legal moves can be played. Drag a piece or click a piece and then its destination. Promoting a pawn opens a picker.
- NEMESIS is the single-threaded **lite** build of [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), vendored in `public/engine/` and started as a Web Worker. The app sets **Skill Level 20** (Stockfish's maximum) and thinks for **1.4 seconds** per move. The lite network is about 1.8 MB. The full network is about 95 MB per file and the multi-threaded builds need cross-origin isolation, which ordinary static hosts do not send. At skill 20 the lite engine is still far past a human game.
- The current game, including the move list, NEMESIS's speeches, the board orientation, and the result, is stored in `localStorage`. A refresh resumes it.
- **Training** is the default. NEMESIS is limited with `UCI_LimitStrength` and `UCI_Elo` (1500–2400, starting at 1900) and thinks for about half a second to a second. Adaptive mode, on by default, raises that rating by 50 when Will wins and drops it by 50 when he loses. Training also has undo, a hint, and a post-game review of Will's three biggest mistakes. **Full Nemesis** is still skill 20.
- New Game, Resign, and Flip board are on the board. Resigning, or being checkmated, ends with NEMESIS saying: `Kneel before me, impotent child.`

## Deploy as static files

`npm run build` writes a self-contained site to `dist/`. Upload that folder anywhere that can serve files. Paths are relative, so the site works at a domain root or a project subpath such as GitHub Pages.

### Vercel

Import the repository, leave the defaults Vite detects, and deploy.

- Build command: `npm run build`
- Output directory: `dist`

### Netlify

- Build command: `npm run build`
- Publish directory: `dist`

### GitHub Pages

The site is published from `johnpatcon76325-bit/Nemesis-vs-Will`. Vite's `base` is `/Nemesis-vs-Will/`, which matches that repository name. The workflow in `.github/workflows/pages.yml` runs on every push to `main`: `npm ci`, tests, `npm run build`, then `actions/configure-pages` (with `enablement: true`), `actions/upload-pages-artifact`, and `actions/deploy-pages`.

Live site: https://johnpatcon76325-bit.github.io/Nemesis-vs-Will/

## Credits and licenses

This project is GPL-3.0-or-later because it vendors Stockfish. See `LICENSE` and `public/engine/COPYING.txt`.

- Stockfish and Stockfish.js: GPL-3.0-or-later. https://stockfishchess.org and https://github.com/nmrugg/stockfish.js
- chess.js: BSD-2-Clause, Jeff Hlywa.
- Board pieces: Colin M.L. Burnett, Wikimedia Commons, CC BY-SA 3.0. See `NOTICE.md`.
- Cinzel and Source Serif 4: SIL Open Font License, via Fontsource.
