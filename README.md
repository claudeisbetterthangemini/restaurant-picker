# Endless chess puzzles

A free chess puzzle web app. The phone invents each puzzle, checks it with Stockfish and matches it to the player's level.

This branch is a separate app that shares this repository for now. It has no link to Restaurant Picker, and it can move to a repository of its own.
Pushing here does not deploy anything: `vercel.json` switches automatic builds off. The site is its own Vercel project, `endless-chess-puzzles`.

- `index.html`: the screen, the player's level, saving, and the Stockfish referee
- `engine.js`: chess rules and search
- `maker.js`: finds puzzles in self-played games, made-up endgames and sharpened attacks, and measures them
- `tactics.js`: names the tactics, and sets how often each comes up from the player's miss rates
- `compose.js`: sets up a wanted tactic (15 kinds) on a position, and makes a puzzle easier or harder by changing the pieces its solution doesn't need
- `model.js`: difficulty model fitted to 41,523 Lichess puzzles
- `openings.js`: common openings, used as starting points
- `worker.js`: runs the puzzle maker in the background
- `sw.js`: keeps the app on the device for offline play. Raise the number in `chess-5` with every release, or phones keep the old files.
- `stockfish.js`, `stockfish.wasm`: [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPL v3, see `stockfish-license.txt`

Difficulty data and openings come from the [Lichess open database](https://database.lichess.org) (CC0).
