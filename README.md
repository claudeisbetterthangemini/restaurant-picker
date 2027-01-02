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
- `sw.js`: keeps the app on the device for offline play, and reloads copies older than version 6, which can't do it themselves.

## Visit counts

The page loads Vercel Web Analytics, which is switched on for this Vercel project. It counts visits by country, device and browser, without cookies. It is not sent any progress or puzzle data, and it records nothing while a phone is offline.

## Releasing

1. Raise the number in `chess-7` at the top of `sw.js`. Without this, phones keep the old files.
2. Add a line at the top of the `releases` list in `index.html` with the same number, the date, and a sentence about what changed. Set `big` to `true` for anything players should know about: they get a yellow notice, then a note once they have it. With `false` the update arrives silently.
- `stockfish.js`, `stockfish.wasm`: [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPL v3, see `stockfish-license.txt`

Difficulty data and openings come from the [Lichess open database](https://database.lichess.org) (CC0).
