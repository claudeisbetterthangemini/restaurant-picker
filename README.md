# Chess opening trainer

A free web app for learning chess openings. It teaches 44 openings move by move, quizzes the player, and plays practice games from the opening book.

This branch is a separate app that shares this repository for now. It has no link to Restaurant Picker, and it can move to a repository of its own.
Pushing here does not deploy anything: `vercel.json` switches automatic builds off. The site is its own Vercel project, `chess-opening-trainer`.

- `index.html`, `app.js`: the screens, lessons, tests, games and saving
- `engine.js`: chess rules and a small fallback engine
- `book.json`: about 39,000 book positions, one per line: games counted, ECO code, name, moves
- `lessons.json`: openings, lines, move explanations, plans and history, written by Claude
- `api/open.js`: the tally of opens, see below
- `sw.js`: keeps the app on the device for offline use. Raise the version number at the top of it with every release, or phones keep the old files.
- `stockfish.js`, `stockfish.wasm`: [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPL v3, see `stockfish-license.txt`
- `font.woff2`: Schibsted Grotesk, SIL Open Font License, see `font-license.txt`

Visit counts: the app sends an empty message to `api/open.js` each time it opens, and that function adds one to a tally in Vercel Web Analytics. The message is not forwarded: the function makes its own request, so the tally holds a time and nothing about the player, their device or where they are. The analytics script is not loaded in the page. Only the page view total means anything there; visitors, country and device describe the function. Players can switch it off under "How this works". Vercel's own delivery log, which every site it hosts has, still holds internet addresses and browser types for a while; that log can't be switched off.

What counts as a book move: it is taught in a lesson, or it has a sound opening name, or it was played at least 50 times and in at least 1% of games from that position (or at least 300 times) in 1,063,036 games between players rated 2400 or higher. Named moves that masters rarely play and Stockfish rates 0.6 pawns or more below the best move are flagged instead.

Opening names: [Lichess chess-openings](https://github.com/lichess-org/chess-openings) (CC0). Move counts: games from [ChessData](https://github.com/rozim/ChessData).
