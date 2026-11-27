# Restaurant Picker

A web app for picking a restaurant together with friends and family. People add it to their phone's home screen, where it opens like an app.

The name is a placeholder. To rename the app, change `app.config.json` (name, short name, colours) and the icons in `public/icons/`.

## Stack

- Vite + React + TypeScript, installable as a web app (manifest + service worker)
- Supabase for the database and sign-in with an emailed one-time code
- Vercel for hosting; every push is rebuilt automatically. Vercel's production branch is currently `claude/project-thread-m8vk29`; switch it back to `main` in Vercel's Environments settings once this work is merged.

## Settings

The app reads two settings at build time. They live in Vercel's project settings, never in this repository:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

For local work, copy `.env.example` to `.env` and fill them in, then run `npm install` and `npm run dev`.

## Database

`supabase/migrations/` holds the schema. Row level security is on for every table: each person can read and change only their own profile.

## Stages

- [x] Stage 1: installable app, code sign-in, preferences and home screens
- [ ] Stage 2: tables and matches
- [ ] Stage 3: after the meal
- [ ] Stage 4: places you know
- [ ] Stage 5: admin tools
- [ ] Stage 6: first round of users
