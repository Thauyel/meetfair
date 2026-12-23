# meetfair

A fair place to meet, for everyone.

**Live:** https://meetfair-mu.vercel.app

Add 2 to 8 people, each with their own starting point and way of travelling: car, walk, bike or public transport. meetfair finds places where **nobody travels much longer than the others**, shows when each person has to leave, and turns the choice into a plan everyone can open. It runs on free, open data, without accounts, tracking or a database.

## What it does

- **Gather.** Type an address, paste a map link (Google short links too), use GPS, drop or drag a pin, or *ask a friend*: they open a link, add only their own place and send it back. Friends can be remembered on the device.
- **Find.** 14 kinds of places or free text, requirements such as wheelchair access, vegan or Wi-Fi, and a personal limit ("30 minutes at most") for anyone who needs one.
- **Decide.** Results are a departures board, with a first look after about three seconds. Opening a row draws everyone's real route and their trips as bars that end at the same moment: equal bars, fair place. Groups can vote on a shortlist by passing a link around, or let it pick.
- **Go.** The plan page has the time, who leaves when and how, the last connection home for evenings out, a note, a calendar entry with a reminder, a QR code and a preview image for chats. It opens offline once visited.

12 languages (Arabic right-to-left), light and dark, keyboard and screen reader, installable. All languages except English are machine-translated and need a native speaker's review.

## How it works

1. **Reachable areas.** Where each person can get to in 15, 30, 45 and 60 minutes. Car, walk and bike use Valhalla isochrones. Transit uses Transitous one-to-all: every reachable stop, plus walking on with the time that is left.
2. **Fair zone.** The smallest time budget at which everyone's areas overlap, green on the map. Groups too far apart to overlap meet where the *longest* estimated trip is shortest, given how each person travels.
3. **Venues.** Overpass (OpenStreetMap, with details) first in the best part of the zone, then in all of it, then in the next budget, until there are enough. Photon is asked at the same time: it knows names only but answers fast, which gives the first look, adds places Overpass cut off, and stands in when Overpass fails.
4. **Exact times.** One Valhalla matrix call per way of travelling for the best 40 candidates. Transit times follow from the reachable stops.
5. **Ranking.** Shortest longest trip, then smallest difference, then least total. Places that are closed on arrival or beyond someone's limit come last. Re-sorting happens in the browser.
6. **Routes.** Opening a place asks for each person's real route, and for transit the itinerary that leaves last and still arrives in time.

The search streams its progress as NDJSON. When the reader leaves, it stops asking the servers.

### Why areas are grids

An hour of Berlin public transport reaches about 20,000 platforms. Merging a walking circle around each as polygons took over a minute. `lib/engine/grid.ts` paints the remaining walking time onto a grid instead and traces the outline: under a second, whatever the number of stops. Overlaps are a bitwise AND of masks, so there is no polygon clipping to fail.

### Where state lives

In the URL. A search, a question to a friend, a vote and a plan are each one link. A vote link carries every vote its sender knows; opening one merges it with those already seen, newest vote per person first, so all devices end up with the same result in whatever order links are passed around (`lib/poll.ts`). Recent searches, remembered friends and preferences stay in the browser's storage. The server receives coordinates and ways of travelling, never names or addresses. Links can be shared with starting points rounded to about 1 km.

## Stack

- Next.js 16 (App Router, Cache Components), TypeScript, plain CSS
- [thauyel ui kit](https://thauyel.com/ui/), vendored unmodified in `styles/` (see `styles/README.md`); app styles in `app/globals.css`
- MapLibre GL with OpenFreeMap tiles, recoloured to the kit; d3-contour for outlines
- next-intl, zod, `opening_hours`, tz-lookup

## Code map

| Path | What |
|---|---|
| `lib/engine/` | Pure search logic: grids, zones, candidates, transit times, ranking. No I/O. |
| `lib/search.ts` | Runs a search over injected `Providers` and yields events. |
| `lib/providers/` | Clients for the public services: timeouts, spacing, retries, hedging, `'use cache'`, mocks. |
| `lib/share-state.ts`, `lib/plan.ts`, `lib/poll.ts` | What links contain, and how friends' answers and votes are merged. |
| `app/api/` | `search` (stream), `route`, `geocode`, `reverse`, `expand` (short links), `og` (preview image). |
| `components/` | UI. `meet-app.tsx` holds the state; `use-search.ts` talks to the API. |
| `messages/` | Translations. Tests check keys, placeholders and that every message is used. |
| `public/sw.js` | Offline shell and visited plans. |
| `docs/PLAN.md` | The development plan behind version 2, and what was left out. |

## Develop

```bash
npm install
npm run dev                    # http://localhost:3000
MOCK_PROVIDERS=1 npm run dev   # synthetic data, no public servers
```

Optional environment variables, to use your own servers:

| Variable | Default |
|---|---|
| `VALHALLA_URL` | `https://valhalla1.openstreetmap.de` |
| `TRANSITOUS_URL` | `https://api.transitous.org` |
| `OVERPASS_URLS` | comma-separated interpreter URLs, asked in order |
| `PHOTON_URL` | `https://photon.komoot.io` |
| `NOMINATIM_URL` | `https://nominatim.openstreetmap.org` |
| `NEXT_PUBLIC_SITE_URL` | origin for absolute links in metadata |

## Test

```bash
npm test               # unit and integration
npm run e2e            # Playwright, desktop and mobile, with axe accessibility checks, against a mock-provider build
LIVE=1 npx vitest run  # manual smoke test against the real public servers; run rarely
```

Set `CHROMIUM_PATH` to use an installed Chromium for the end-to-end tests.

## Deploy

The project deploys to Vercel as is: every push to `main` deploys production through the Git integration.

- Functions run in Frankfurt (`vercel.json`), next to the routing, transit and venue services, which are all in Europe. That matters more for the search time than the distance to the user.
- Vercel Firewall rate-limits `/api/search` to 10 requests per minute per IP. The Hobby plan allows only one such rule; the other routes are CDN-cached and have a best-effort limit per server instance (`lib/limit.ts`).
- Before promoting the app widely, tell the Transitous team about it (Matrix channel), as their API policy asks.

### Cloudflare Workers

The app also runs on Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare), configured in `wrangler.jsonc` and `open-next.config.ts`. Cloudflare Pages only takes static Next.js exports, so it cannot run the API routes.

```bash
npm run cf:preview  # build and run in the Workers runtime
npm run cf:deploy   # deploy what cf:build produced
```

In Workers Builds, set the build command to `npm run cf:build`, the deploy command to `npm run cf:deploy`, and the build variable `SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK=1` (the build machine's folders fail a check in `@swc/core`, which next-intl loads).

- Prerendered pages come from a read-only cache in the static assets. Answers from the routing and venue services are not kept between requests there; add an R2 or KV incremental cache for that.
- `public/_headers` repeats the headers of `next.config.ts` that matter for static files.
- There is no firewall rule: `/api/search` relies on the limit per server instance in `lib/limit.ts`.
- The public Photon server failed every request made from a Worker (December 2026), so address search needs `PHOTON_URL` set to another instance there.

## Data and fair use

The app relies on volunteer-run public services: OpenStreetMap, Overpass, Photon (komoot), Nominatim, FOSSGIS Valhalla, Transitous and OpenFreeMap. Calls are cached, spaced out and cancelled when nobody is waiting. If traffic grows, point the variables above at self-hosted instances.

Known limits:
- Transit coverage depends on each city's open timetable data.
- The public Overpass server is sometimes very slow. The app then shows results without details and says so.
- Groups can be up to 150 km apart.

Map data © OpenStreetMap contributors. Transit data: [transitous.org/sources](https://transitous.org/sources). Font: Departure Mono, SIL OFL 1.1.

## License

MIT
