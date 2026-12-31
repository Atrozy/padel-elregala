# Padel Elregala

The padel ladder for our group: matches, live scoring, rankings and tournaments.

- **Web app (iPhone and any browser):** https://padel-elregala.rnker-web.workers.dev
- **Android app:** download the newest file from https://github.com/Atrozy/padel-elregala-app/releases/latest

## What is in here

| Folder | What it is |
| --- | --- |
| `src/app`, `src/components` | The screens (Expo / React Native, also built for the web) |
| `src/engine` | Ratings, points, draws and tournament rules, with tests |
| `src/cloud` | How the app talks to the server |
| `server` | The server (Cloudflare Worker) and the database layout (`schema.sql`, Cloudflare D1) |

## Branches

- `main`: the version people are using (the released Android app and the live web app)
- `staging`: next version, being tried out
- `dev`: work in progress

## Commands

```
npm install
npx jest                 # unit tests
npx tsc --noEmit         # type check
npx expo export --platform web --output-dir dist-web   # build the web app
cd server && npx wrangler deploy                        # put server + web app online
```
