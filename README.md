# Isogloss

**Grow a world where languages evolve, then listen to it, map it and decipher it.**

An *isogloss* is a line on a map: on one side people say a word one way, on the other side
another way. Isogloss grows a world where such lines appear by themselves. An invented people
settles an island. Real, attested kinds of sound change start in one village and spread to the
next, slowed by mountains and water. After a few thousand years you have language families,
dialect chains, loanwords and irregular plurals that nobody designed.

Open it: **<https://agallant.github.io/isogloss/>**

## What you can do

- **Watch three thousand years pass.** Play or drag the timeline as villages are founded, sounds
  change and languages split. Tap a village to read and hear how people talk there.
- **Follow a word** back to its oldest form, through every change, loan and new meaning, and see
  on the map where people say it differently.
- **Be told the story of the island**: who landed, which sound change travelled furthest, whose
  language was given up, which two words nobody would guess are the same. All of it is found in that
  island's own history.
- **Do the detective work**: lay two villages side by side to find which sounds answer each other, or
  work out which changes, in which order, turned a village's old words into today's.
- **Hear one small tale** as every village tells it in any century, and follow a line of it for
  3,000 years while words wear down into grammar.
- **Walk across the island** and hear one word change from village to village.
- **Read what they wrote.** Villages invent writing, borrow it, wear the letters down and keep
  spelling words the way their ancestors said them.
- **Solve puzzles**: find where a stranger is from, work out a lost word, read an old stone. There
  is a new expedition every day, the same for everybody.
- **Ask what if.** Raise mountains, cut a strait or build a road in almost any year (100 to 2800), and
  compare what came of it with what would have happened.
- **Keep worlds** with notes, share them as links, and save everything to a file.

The goals it was built to, with how each is checked, are in [docs/VISION.md](docs/VISION.md).

## Install it

It works offline after the first visit, and everything stays on your device.

- **iPhone or iPad:** open the link in Safari, tap *Share*, then *Add to Home Screen*.
- **Android:** open it in Chrome, then *⋮ → Add to Home screen → Install*.
- **Computer:** in Chrome or Edge, click the install icon in the address bar.

## Run it locally

Needs Node 24 (see `.nvmrc`; 22 also works).

```sh
npm ci
npm run dev        # http://localhost:5173
npm test           # unit tests, no browser needed
npm run typecheck
npm run lint
npm run build      # static site in dist/, with the service worker
npm run preview    # serves dist/, to try installing and offline use
```

## How it's built

| Path | What's there |
| --- | --- |
| `src/core/` | The world itself: pure TypeScript with no DOM, replayed exactly from a seed |
| `src/core/laws.ts` | The sound laws, each with an example and where it happened in real languages |
| `src/core/history.ts` | The simulation: settlement, contact, sound change, loans, new words |
| `src/core/grammar.ts` | How words wear down into grammar, worked out from the finished history |
| `src/core/story.ts` | Looks through a finished history for the story it tells |
| `src/core/workbench.ts` | Compares two villages, and makes the puzzle of the missing years |
| `src/core/voice.ts` | The speech synthesiser, which builds every sound from formants |
| `src/ui/` | The chart (canvas) and the controls (Preact) |
| `pwa/` | A small Vite plugin that writes the manifest and the service worker |
| `tests/` | Vitest, run headless |

TypeScript, [Vite](https://vite.dev), [Preact](https://preactjs.com) with signals, and
[d3-delaunay](https://github.com/d3/d3-delaunay) for the Voronoi cells. No other runtime
dependencies.

Pull requests, checks and deployment are described in
[.github/setup/README.md](.github/setup/README.md).

## Licences

Code: see [LICENSE](LICENSE). The bundled fonts are renamed subsets of Gentium and Barlow Semi
Condensed, under the [SIL Open Font License](src/assets/fonts/OFL.txt).
