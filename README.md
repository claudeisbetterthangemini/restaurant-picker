# Restaurant Picker

A web app for picking a restaurant together with friends and family. People add it to their phone's home screen, where it opens like an app.

The name is a placeholder. To rename the app, change `app.config.json` (name, short name, colours) and the icons in `public/icons/`.

## Stack

- Vite + React + TypeScript, installable as a web app (manifest + service worker)
- Supabase for the database and sign-in with an emailed one-time code
- Vercel for hosting; every push is rebuilt automatically. Vercel's production branch is currently `claude/project-thread-u9nylv`; switch it back to `main` in Vercel's Environments settings once this work is merged.

## Settings

The app reads two settings at build time. They live in Vercel's project settings, never in this repository:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

For local work, copy `.env.example` to `.env` and fill them in, then run `npm install` and `npm run dev`.

Restaurant search runs in the Supabase edge function `supabase/functions/find-places`. Its settings live in Supabase > Edge Functions > Secrets, never in this repository:

- `GOOGLE_PLACES_API_KEY`: the Google Places API (New) key. Until it is set, the function uses made-up sample restaurants so tables can be tested.
- `PLACES_DAILY_CAP` (optional): real searches allowed per day across everyone, default 40. Each person is also held to 10 a day.

## Database

`supabase/migrations/` holds the schema. Row level security is on for every table. Each person can read and change only their own profile, and can read only the tables they sit at. Every change to a table goes through a database function that checks who is asking. A daily job closes tables after a day and trims stored Google details after 30 days.

## Trying a table

Sign in on two phones (or a phone and a computer). One person taps Start a table, shares the link, adds a ZIP code and taps Find places. Until the Google key is set, the matches are made-up sample restaurants, marked as samples on screen. The shortlist runs from 3 places for five or more people up to 8 for one person. Tables of four or more get two picks each (2 and 1 points), tables of two or three get three (3, 2 and 1 points), and someone on their own just chooses one. The table decides once all picks are in, or when the host settles it.

## Stages

- [x] Stage 1: installable app, code sign-in, preferences and home screens
- [x] Stage 2: tables, matches and picks
- [ ] Stage 3: after the meal
- [ ] Stage 4: places you know
- [ ] Stage 5: admin tools
- [ ] Stage 6: first round of users
