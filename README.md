# Restaurant Picker

A web app for picking a restaurant together with friends and family. People add it to their phone's home screen, where it opens like an app.

To invite someone, text them the setup guide at `/setup` (https://restaurant-picker-beryl.vercel.app/setup). It walks through adding the app to the Home Screen with pictures, with separate steps for iPhone (Safari) and Android (Chrome); it picks the right ones for the phone, and there's an iPhone/Android switch at the top. Add to Home Screen works right from that page. `?os=android` or `?os=ios` forces one set of steps.

The name is a placeholder. To rename the app, change `app.config.json` (name, short name, colours) and the icons in `public/icons/`.

## Android

The same link works in Chrome on Android. Chrome's install prompt is caught (`src/install.ts`) and offered as an Install button in the app's banner; otherwise the banner points to the ⋮ menu. Android's Back button steps back inside the app instead of closing it. Notifications use a one-colour badge icon (`public/icons/badge-96.png`).

## Countries

The app works outside the US. Each person's country (Preferences > Where you live, defaulting to the phone's language and region setting) decides the wording ("ZIP code" in the US, "Postcode" elsewhere), miles or km, and the money sign on price levels. A table eats in one country: it starts in the host's, and the host can change it under the postcode box, so friends from different countries can share a table. Postcode shapes are checked per country in `src/region.ts` (and loosely on the server in `supabase/functions/_shared/postcode.ts`); saved areas outside the US are stored as `GB:SW1A 1AA`, US ones as plain ZIP codes. Countries without postcodes can't search yet.

## Stack

- Vite + React + TypeScript, installable as a web app (manifest + service worker)
- Supabase for the database and sign-in with an emailed one-time code
- Vercel for hosting; every push is rebuilt automatically. Vercel's production branch is currently `claude/project-thread-iurk7l`; switch it back to `main` in Vercel's Environments settings once this work is merged.

## Settings

The app reads two settings at build time. They live in Vercel's project settings, never in this repository:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Vercel builds production from the branch set in Vercel > Settings > Environments > Production (Branch Tracking). Every push to that branch goes live. Saving a new branch there does not redeploy by itself (the dashboard's Redeploy asks for an emailed code), so push a commit afterwards.

For local work, copy `.env.example` to `.env` and fill them in, then run `npm install` and `npm run dev`.

Restaurant search runs in the Supabase edge function `supabase/functions/find-places`. Its settings live in Supabase > Edge Functions > Secrets, never in this repository:

- `GOOGLE_PLACES_API_KEY`: the Google Places API (New) key. Until it is set, the function uses made-up sample restaurants so tables can be tested.
- `PLACES_DAILY_CAP` (optional): real searches allowed per day across everyone, default 40. Each person is also held to 10 a day.

Rating reminders run in the edge function `supabase/functions/send-reminders`. A database job checks every minute and calls it only when a reminder is due. It sends a phone notification (web push), and an email to anyone without notifications once email is set up. Its notification keys are made by the function itself and kept in Supabase Vault. Optional settings, in the same Secrets page:

- `SMTP_USER` and `SMTP_PASSWORD`: a Gmail address and a Google app password for it, for the email fallback. Without them, reminders go only as notifications.

Places you know runs in the edge function `supabase/functions/places-nearby`. It lists restaurants around each person's areas, searches them, and fills in the places they've tried. It asks Google for basic details only (the cheaper tier) and keeps them for up to 30 days (area lists for a day), so repeat visits cost nothing. It has its own daily cap, separate from table searches:

- `BROWSE_DAILY_CALLS` (optional): Google calls a day for browsing across everyone, default 120. Each person gets a third of it.

## Database

`supabase/migrations/` holds the schema. Row level security is on for every table. Each person can read and change only their own profile, and can read only the tables they sit at. Every change to a table goes through a database function that checks who is asking. A daily job closes tables after a day and trims stored Google details after 30 days.

## Trying a table

Sign in on two phones (or a phone and a computer). One person taps Start a table, shares the link, adds a ZIP code or postcode and taps Find places. Until the Google key is set, the matches are made-up sample restaurants, marked as samples on screen. The shortlist runs from 3 places for five or more people up to 8 for one person. Tables of four or more get two picks each (2 and 1 points), tables of two or three get three (3, 2 and 1 points), and someone on their own just chooses one. The table decides once all picks are in, or when the host settles it.

## After the meal

When a table decides, everyone at it gets a reminder: 1½ hours after a dine-in decision, 1 hour after takeout. Each person can change it to 1, 1½ or 2 hours, or none, on the decision screen. On iPhone, notifications only work in the app opened from the Home Screen (iOS 16.4 or later), after tapping Allow. On Android they work in Chrome and in the installed app. The reminder opens the feedback form: food and experience ratings, dishes (shared per place, with typo matching), would you go again, quick tags, whether the options were good, and a private note. Home shows a Rate your meal card for a week.

## Stages

- [x] Stage 1: installable app, code sign-in, preferences and home screens
- [x] Stage 2: tables, matches and picks
- [x] Stage 3: after the meal
- [x] Stage 4: places you know
- [x] Stage 5: admin tools
- [ ] Stage 6: first round of users

## Places you know

Home > Places you know. Add up to five ZIP codes, then mark the places you've tried and rate the food from 1 to 5. Tapping Dishes, dietary options and more opens the place screen: how you've had it, food and experience ratings, the dishes you've had (from the shared list), which dietary options it has enough of (only what you've seen yourself), good-to-know tags and a link to the menu. Meals rated after a table count as tried too.

Your ratings shape your own matches: places you rated well rank higher, more so if you prefer places you know, and places you rated low drop. Dietary options someone confirmed show on the matches as "Alice confirmed gluten-free options", with names only for people at the table. From the matches screen anyone can tap Know this place? to confirm options, or add a menu link, which is shared at every table from then on.

## Admin tools

Home > Admin, shown only to people listed in the `app_admins` table (add someone with `insert into public.app_admins (user_id) values ('<their account id>')`). It has three parts.

- New tag suggestions: once a month (the 1st, about 9 am New York time) the edge function `supabase/functions/admin-jobs` reads the notes nobody has read yet, takes out names, emails, phone numbers and links, and sends them to Claude in one batch without account ids, places or dates. Claude matches notes to existing quick tags (the person is then asked on Home whether to add that tag to their meal) and groups new ideas. Mentions carry over between months, and an idea reaches the approval screen once 3 different people have mentioned it. Approved tags join the feedback form in their group; rejected ones aren't suggested again. "Run the tag job now" reads this month's notes so far.
- Were the options good ones: the monthly yes, mixed and no answers from the feedback form, leaving out tables that used sample places.
- Daily check: every morning the database calls the same function, which looks for failed jobs, late reminders, failing searches, missing keys, database size and the end of Google's free trial (February 26, 2027), and sends the admins a phone notification (and an email, once `SMTP_USER` and `SMTP_PASSWORD` are set) when something is wrong. Vercel also calls `/api/keepalive` once a day (see `crons` in `vercel.json`), so the free Supabase project gets traffic even if the database schedule stops.

Settings, in Supabase > Edge Functions > Secrets:

- `ANTHROPIC_API_KEY`: a Claude API key, for the tag job. Without it the job is skipped and the admin page says so. A month of notes costs a few cents (about $4 per million input tokens and $20 per million output tokens), and each run reads at most 200 notes.

The shared quick tag list lives in `supabase/functions/_shared/tagList.ts`, used by both the app and the tag job.

