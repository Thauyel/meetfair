# thauyel ui kit

`thauyel.css` and `fonts/` are unmodified copies of the kit at <https://thauyel.com/ui/> (v2).
They are vendored so the app works offline and under a strict Content-Security-Policy.

`../public/ui/theme.js` is the kit's script with neutral comments. **The site is anonymous**: nothing it serves may name or link
to its author, and that file is served as it is (stylesheet comments are dropped by the build). `npm run e2e` checks this.

To update: `npm run update-kit`, then look at the app. Never edit these files here; app styles live in `app/globals.css`.

Font: Departure Mono by Helena Zhang, SIL Open Font License 1.1 (`fonts/OFL-departure-mono.txt`).
`assets/departure-mono.otf` is the same font unpacked, because link preview images cannot read woff2.
