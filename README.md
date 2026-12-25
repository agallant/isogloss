# Isogloss

**Grow a world where languages evolve, then listen to it, map it and decipher it.**

An *isogloss* is a line on a map: on one side people say a word one way, on the other side
another way. Isogloss grows a world where such lines appear by themselves. An invented people
settles an island. Real, attested kinds of sound change start in one village and spread to the
next, slowed by mountains and water. After a few thousand years you have language families,
dialect chains, loanwords and irregular plurals that nobody designed.

Open it: **<https://agallant.github.io/isogloss/>**

What it aims to become, and how I'll know it got there, is in [docs/VISION.md](docs/VISION.md).
So far it charts the land.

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
