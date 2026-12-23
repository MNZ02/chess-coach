# Chess coach

Personal chess trainer for Chess.com user `axle02` (rated about 460 in rapid), published as one Claude artifact page.

- Artifact slug: `8a52019c-28f3-40e4-92ed-6360af795ae0` (title "Chess coach"). Publish with `publish_files`; the artifact's files are `index.html`, `css/app.css`, `js/*.js` and `data/*.json`, all from `site/`.
- Page capabilities: `db` + `user` (training progress saved per person under `data/users/<id>/`), `sample` (the "Ask the coach" button).
- Stockfish in the artifact is the pure-JavaScript build loaded from unpkg (`stockfish@19.0.1/bin/stockfish-19-asm.js`) inside a blob Worker. The faster WASM build can't be used: the page can't fetch other hosts. chess.js 0.10.3 comes from cdnjs.

## Two homes, one codebase
`site/` runs in two places. `standalone` in `site/js/engine.js` (no `window.claude`) tells them apart.
- **Claude artifact**: "Ask the coach" and progress saved to the Claude account. Can't contact Chess.com, so there is no update button.
- **Phone app** (any static host; `.github/workflows/pages.yml` deploys `site/` to GitHub Pages on push to `main`): installable, works offline (`sw.js`), and has **Check for new games** (`js/sync.js`). No coach; progress is in this device's localStorage.

The button downloads new games from the Chess.com API and analyses them on the device with the lite WASM Stockfish in `site/vendor/stockfish/` (GPLv3, keep `Copying.txt`). Results go in IndexedDB (`chess-coach-games`) and are merged with the published `games.json`/`puzzles.json`; published games win.

`site/js/analysis.js` is a port of the analysis in `scripts/update.py`: change both together, then run
`node scripts/test/compare.mjs <chess.js 0.10.3 file> 6`. Re-grading cached games must be 100% identical; the end-to-end part differs slightly (smaller engine). Headless Chrome gets a 403 from Chess.com: test the real download in normal Chrome.

## "Update my chess games"
1. `.venv/bin/python scripts/update.py`: fetches new games from the Chess.com public API into `data/raw/`, analyses the new ones with the local Stockfish (`/opt/homebrew/bin/stockfish`, cached per game in `data/cache/`), and writes `site/data/games.json` + `site/data/puzzles.json`.
2. Republish `site/data/games.json` and `site/data/puzzles.json` to the artifact (patch mode; also commit and push if the phone app is deployed), then tell the user what's new (games added, mistakes found, puzzles added).

Changing `ANALYSIS_VERSION` in `scripts/update.py` re-analyses every game (about 5 minutes on this Mac).

Move grades (Brilliant/Great/Best/Excellent/Good/Book/Forced/Inaccuracy/Mistake/Miss/Blunder) and accuracy come from the `grade` step: Stockfish depth 14, MultiPV 2 on every position, cached in `data/cache/<id>.pos.json`. The thresholds are win% drops (Lichess formula). Accuracy is Lichess's game-accuracy formula. Changing only the grading rules: bump `MOVES_VERSION`; this reuses the cached positions and runs in seconds. Changing `POS_VERSION` or `MOVE_DEPTH` re-runs Stockfish (about 16 minutes). Book moves are moves from `openings.json`, so after changing the repertoire, bump `MOVES_VERSION`.

## Content
- `content/build_openings.py` → `site/data/openings.json`: the repertoire (Caro-Kann against 1.e4, ...d5/...c6 against 1.d4 and others, 1.e4 with the Italian as White, plus traps). It checks every line with python-chess and Stockfish.
- `content/build_endgames.py` → `site/data/endgames.json`: endgame exercises with a goal (mate / promote / win / draw), each verified with Stockfish.
Progress records use the ids `op:<line id>`, `pz:<puzzle id>` and `eg:<exercise id>`. Renaming an id resets that item's progress.

## Layout
`site/js`: `grades.js` (grade labels, colours, eval graph), `main.js` (data loading, #hash routing), `board.js` (board UI), `engine.js` (Stockfish worker), `uci.js` (engine output parsing), `analysis.js` + `sync.js` (new games on the device), `store.js` (progress, spaced repetition), `coach.js`, `play.js` (free play against Stockfish), and one file per section: `today`, `review`, `openings`, `tactics`, `endgames`.
