# SGC Mission Control

A focus timer and task tracker with a gate theme, built as a PWA. Hosted on GitHub Pages and used on desktop and phone.

Planned work lives in `ROADMAP.md`. Read it at the start of a session, and update it when something ships or a new idea is agreed.

## Stack
- Plain HTML/CSS/JavaScript with no build step and no dependencies. Keep it that way unless there's a strong reason.
- `index.html` holds the markup for every view. `styles.css` styles them. `app.js` holds all the logic, split into sections by banner comments.
- `sw.js` is the service worker for offline use. **Bump `CACHE` in `sw.js` whenever you change a cached file**, or installed copies keep the old version.

## Privacy rules (important)
- User data lives **only** in `localStorage` (key `sgc-mc-v1`) on each device. No servers, analytics, trackers, external fonts or CDNs.
- Never commit real personal data. Fixtures and examples use made-up missions with fictional names.
- Export/import of JSON is the only way data moves between devices.

## Theme and IP
- Fan-themed but original. Draw all visuals in code (SVG/CSS) and synthesize all sounds with Web Audio. Don't add images, audio, logos or exact glyph designs from the show.

## Conventions
- Build DOM with `textContent` and never `innerHTML` with user data, to avoid XSS.
- Design for the phone first and keep touch targets large. Respect `prefers-reduced-motion`.
- Tests live in `tests/` and run with `node --test` (Node's built-in runner plus the pre-installed Playwright; no packages to install in cloud sessions). Add or update a test whenever behaviour changes. Test data must be fictional.
- Hooks in `.claude/settings.json` syntax-check edited JS files and run the test suite before Claude finishes a turn. A failing suite blocks the turn, so fix it rather than working around it.
- Release with the `/ship` skill (`.claude/skills/ship/`): cache bump, tests, screenshots, then merge to `main` only after the user confirms. `node tests/screenshots.js <dir>` takes the review screenshots.

## Running tests on your own computer
The browser tests need Playwright, which is pre-installed in Claude cloud sessions (don't install it there). On your own computer, from the project folder:
```bash
npm install --no-save playwright
```
```bash
npx playwright install chromium
```
Without Playwright, the test hook skips the suite instead of blocking.

## Running locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000. The service worker needs http(s), so opening the file directly won't register it.
