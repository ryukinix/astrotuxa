# AstroTuxa

Astronomy-themed 6×6 browser puzzle game with single/rotatable double pieces, continuous 3+ alignment merges (lines, L, T, and cross), 3×3 Supernova blasts, and real-time multiplayer (Collaborative & Competitive).

## Rules

- **6×6 Grid:** Place random single or rotatable double pieces from the bottom cursor onto the grid (tap/click, drag from cursor, mouse wheel or `R` to rotate).
- **Merge 3+:** Aligning 3 or more identical tiles continuously in a straight line, **L**, **T**, or **+** merges them into the last placed tile (pivot), upgrading `1 → 2 → 3 → 4 → 5 → 6 → ★` (with automatic chain reactions).
- **Supernova 3×3:** Two adjacent Stars (`★`) detonate a 3×3 area around the pivot, destroying all surrounding tiles and awarding `(sum of destroyed tiles) × 7` points.
- **Multiplayer:**
  - **Collaborative:** 2 players alternate turns on the same shared board (online room or local pass-and-play).
  - **Competitive:** Each player plays their own board while watching the opponent's score live.

## Running Locally

```bash
npm install
npm run build
npm start
```

The server listens on `0.0.0.0:8764` by default (override with `PORT`).

## Docker

```bash
docker build -t astrotuxa:latest .
docker run -d --name astrotuxa -p 8764:8764 astrotuxa:latest
```

## Development & Tests

```bash
npm run dev
npm run typecheck
npm test
```
