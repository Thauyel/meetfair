# meetfair 2 — development plan

**Status: built.** Sections 1 to 3 describe the starting point and the scope; section 7 records what the reviews changed.

Written 23 December 2026, after reading the whole codebase, running the app on desktop and mobile, and testing the real data services.

## 1. Where the app stands

The core idea is strong: ask for *everyone's* travel time, not the midpoint on a map. The engine is pure and tested, the providers are injectable, and there are no accounts, no database and no tracking. All of that stays.

What stops people from actually using it to meet:

| # | Finding | Evidence | Severity |
|---|---|---|---|
| F1 | **Searches with a transit user hang in big cities.** | On the live site a Berlin search (one transit, one car) sent one line in 60 s and died. Locally, the circle union takes 6 s, 16 s and 19 s for the first three budgets. | Critical |
| F2 | **Transit areas are wrong above ~15 minutes.** Only the 400 nearest of 20,089 stops are used. | `MAX_STOPS` in `lib/engine/zones.ts` | Critical |
| F3 | **A search that dies leaves the spinner running for ever.** The client never notices a stream that ends without a result. | `fetchSearch` in `meet-app.tsx` | High |
| F4 | **Results are invisible on desktop.** They render below the whole form, off screen. On a phone they sit under ~900 px of form. | Screenshots | High |
| F5 | **Shared links open on a map of the world.** The camera fit runs before the map exists. | Screenshots | High |
| F6 | "Within about 45 minutes" is shown above trips of 46–53 minutes: areas ignore the street detour that times include. | Screenshots, `transitArea` | Medium |
| F7 | Far-apart groups search around the geographic centre, ignoring who drives and who walks. If nothing is there, they get nothing. | `centroidZone` | Medium |
| F8 | A meeting time is read in the *browser's* time zone, not the venue's. | `departAt` in `meet-app.tsx` | Medium |
| F9 | Closing the tab does not stop the search; it keeps using volunteer-run servers. | `app/api/search/route.ts` | Medium |
| F10 | Google Maps short links, what phones actually share, are rejected. | `parse-location.ts` | Medium |
| F11 | Next.js 16.4.2 has published cache-leak advisories that touch features used here; 20 audit findings in total. | `npm audit` | Medium |
| F12 | A script is loaded from unpkg.com, although the footer promises no tracking. No CSP. | `map-view.tsx` | Medium |

And the product stops half way: it finds a place, but does not help the group **decide**, **agree** and **get there**.

## 2. What meetfair 2 is

> From "where should we meet?" to everyone at the same table, in one link.

Four jobs, in order:

1. **Gather** — get everyone's starting point without a phone call.
2. **Find** — places that are fair, really open, and really reachable.
3. **Decide** — see why a place is fair and compare it at a glance.
4. **Go** — each person knows when to leave and how to get there.

### Principles

- **No accounts, no database, no analytics.** Everything lives in the link or on the device. A feature that needs a server-side store is out.
- **Free and open data only**, used politely: cached, throttled, and cancelled when nobody is waiting.
- **Honest.** Estimates look like estimates. Missing data is said, not hidden.
- **Old links keep working.** Every share link made with v1 opens in v2.
- **Twelve languages, both directions, keyboard and screen reader**, in every feature and not as a later pass.

### The signature: the arrival line

Fairness is shown as one picture, used everywhere: every person's trip is a bar that **ends at the same moment**, the arrival. Where a bar starts is when that person leaves. Equal bars mean a fair place. Drawn with the kit's segmented meter, it reads like a row on a departures board. It replaces four separate numbers, and it works in a result card, on the plan page and in the link preview.

## 3. Work packages

### A. Engine: correct and fast (F1, F2, F6, F7)

- **A1 Raster reachability.** Replace the circle union with a travel-time grid. Each stop spreads its remaining walking time onto the grid, and contours give the polygons. Cost follows the grid size, not the number of stops. *Target: every budget for Berlin in under 1 s total, using every stop.*
- **A2 Raster overlap.** Intersect people's areas as masks on a shared grid. No polygon clipping, so no clipping failures.
- **A3 One walking model.** Areas and times both include the street detour.
- **A4 Fair centre for far-apart groups.** Search where the *longest estimated trip* is shortest, given each person's way of travelling. Widen when it is empty.
- **A5 Trip limits.** "I can travel 30 minutes at most", per person. Limits shape the zone and drop venues that break them.
- **A8 Best part first.** A dense zone holds thousands of places and Overpass lists a few hundred in no useful order, so ask first where the longest trip is shortest. *(Added during the live tests: two runs of the same search disagreed by three minutes.)*
- **A6 Fairness score**, 0–100, from how evenly the travel time is spread; explained in words, never a bare number.
- **A7 Up to eight people.**

### B. Venues worth going to

- **B1 Opening details.** "Closes 22:00", "Opens 18:00", and a warning when a place closes within an hour of meeting.
- **B2 More places to meet.** Library, shopping, games and fun, sport, playground, viewpoint and beach.
- **B3 More needs.** Vegan, halal, Wi-Fi, dogs allowed.
- **B4 Venue details.** Address, phone, website, menu, cuisine, accessibility, from OpenStreetMap tags, all sanitised.
- **B5 Resilience.** Configurable endpoints through environment variables, and a second Overpass server that is asked when the first is slow.

### C. Getting there

- **C1 Real routes on the map** for the chosen place: one line per person, in that person's colour.
- **C2 Real itineraries for transit.** "Walk 7 min → S7 → walk 2 min", with line colours, from Transitous.
- **C3 Leave-by times** for everyone, working back from the arrival.
- **C4 The venue's time zone** for planning a meeting in another city (F8).

### D. A panel built around the task (F4, F5)

- **D1 Two views.** Edit and results. Results take the panel as soon as a search starts; a summary bar shows the search and leads back to it.
- **D2 Map that keeps up.** Fits on load, draggable starting points, hover links the list and the map, layers can be switched off.
- **D3 A sensible first screen.** The map opens near the user, worked out from the browser's time zone with no location request, and address search is biased there.
- **D4 "Pick for us"** for groups that cannot decide.
- **D5 Visual identity: the [thauyel ui kit](https://thauyel.com/ui/).** One pixel monospace, enamel paper by day, carbon by night, amber for the one thing that matters, sage for what is fair. Its centrepiece is a departures board, which is exactly what this app produces, so **results are a departures board**. The kit's stylesheet, font and theme script are vendored unmodified; shadcn, Base UI, Tailwind, sonner, next-themes and the icon set are removed. The person palette is checked for colour blindness, and the map is recoloured to match.
- **D6 Failure states.** Error boundary, not-found page, dead-stream detection and a timeout (F3).

### E. Together, without a server

- **E1 Names.** People are people, not "Person 2".
- **E2 Ask a friend.** An empty seat has an "Ask" button. The friend opens the link, sees "Where are you starting from?", fills in only their own place and sends it back.
- **E3 My people.** Save friends with place and way of travelling, on this device only.
- **E4 The plan page.** One link for the chosen place: when, where, when each person leaves, directions, add to calendar, QR code and print.
- **E5 Link previews.** The plan's image shows the place, the time and the arrival line in any chat app.
- **E6 Private sharing.** Hide exact starting points: places are rounded to about 1 km and address labels removed before the link is made.
- **E7 Better input.** Google Maps short links are expanded on the server behind a strict allow-list, and phones can share a place straight into the app.

### F. Platform

- **F1 Security.** Patched dependencies, Content-Security-Policy, no third-party scripts, bounded inputs, cancelled searches stop upstream work (F9, F11, F12).
- **F2 Offline.** The app shell and visited plan pages open without a connection.
- **F3 Discoverable.** robots, sitemap, canonical and hreflang, Open Graph, structured data, manifest shortcuts.
- **F4 Accessible.** Automated axe checks on every main screen, in light and dark; focus moves with the view.
- **F5 Translated.** Every new string in all 12 languages, with the existing key and placeholder test.

### G. Quality

- Unit tests for every engine and library module; the real Berlin case becomes a regression test with a time limit.
- End-to-end tests for each job above, on desktop and mobile.
- CI runs its checks in parallel.
- README, architecture notes and this plan updated to what was really built.

### Backend decision

The backend stays stateless and is not restarted from zero: the search flow, the provider boundary and the tests are sound. What gets replaced is the geometry core (A1, A2, A4), the ranking inputs and the request format. What gets added is routing, itineraries, link expansion and time zones. No database: it would need accounts or abuse handling, and it would break the promise that a search lives only in its link.

## 4. Order of work

1. **Foundation**: dependencies, engine (A), streaming and cancellation.
2. **Data**: venues (B), routes (C), short links, time zones.
3. **Interface**: panel, map, details, identity (D).
4. **Together**: names, ask a friend, saved people, plan page, previews (E).
5. **Platform**: CSP, offline, SEO (F).
6. **Review loops**: read every diff as a stranger, look at every screen, run against real services, fix, repeat until a pass finds nothing worth fixing.

Each step ends with lint, types, unit tests and end-to-end tests green, and its own commit.

## 5. Left out on purpose

| Idea | Why not |
|---|---|
| Chat, live location | Needs a server-side store or a third party. The link is the shared state. *(Voting was on this list too; section 8 shows how it works without a server.)* |
| Ratings and photos | No open source of good quality; scraping is out. |
| Weather at the meeting time | Nice, but one more third party for little decision value. Revisit. |
| Prices, booking | No open data. |
| Native apps | The PWA covers install, share target and offline. |

## 6. How we know it worked

- A Berlin search with transit finishes. It did not before.
- From an open shared link to visible results with no scrolling, on desktop and phone.
- A v1 link still opens and searches.
- Zero known vulnerabilities, zero axe violations, zero third-party scripts.
- Every string in 12 languages.

## 7. What the reviews changed

| Round | How | Found and fixed |
|---|---|---|
| Screens | Every view in light, dark, phone and Arabic | Shared links loaded the wrong part of the map first; Turkish header wider than a phone; unreadable © in the pixel font; plan map below the footer |
| Real data | Berlin, Istanbul, Milan, Milan–Turin | The best places could be cut off by Overpass's result limit (A8); waiting time shown as travel time; a too generous "very fair" |
| Tests | 45 browser tests on desktop and phone, axe on every main screen | Map worker missing offline; French and Indonesian wider than 360 px; a pending address update could cancel a language switch; the app's own route limit was too tight for eight people |
| Code | Two passes over the whole change | Addresses could leak through names in "hidden" plans; Overpass timeouts cached as empty areas; queueing counted as a slow provider; closed places counted as enough; answers opened twice added a person twice; a reload lost a friend's answer; full storage looked like being offline |

## 8. Second round

| What | Why | How |
|---|---|---|
| **First look in 3 seconds** | 10 to 13 s of waiting, most of it for opening hours | Two sources at once. The fast one gives a preview with estimated times; the detailed one replaces it. Nothing being read is closed, and a dying connection leaves the preview standing. Measured live: 2.5 to 4 s instead of 10 to 13 s. |
| **Better lists** | Each source cuts off its list somewhere else | Merged: details from one, extra places from the other. |
| **Vote together** | The app found places but did not help a group agree | Approval voting on 2 to 6 places. Votes travel in the link and merge in any order, newest per person first, so every device reaches the same result. Ties go to the fairer trip. |
| **Getting home** | For an evening out, the way back matters as much | The last connection before 03:30 for everyone who came by public transport, and a warning when there is none after the meeting. |
| **One way to navigate** | A delayed address update could cancel any navigation | `components/use-go.ts` |
