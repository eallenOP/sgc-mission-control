# SGC Mission Control

A focus timer and task tracker with a gate theme, built as a PWA. Hosted on GitHub Pages and used on desktop and phone.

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
- After changing JS, run `node --check app.js`.

## Running locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000. The service worker needs http(s), so opening the file directly won't register it.
