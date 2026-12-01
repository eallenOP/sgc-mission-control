# Roadmap

Ideas agreed with the owner but not built yet, roughly in priority order.
Move items to "Shipped" when they go live, and add new ideas as they come up.

## Next

### Dr Jackson's Archive: language and mythology study
A study section in the spirit of Dr Jackson's research notes. **Plan it in plan mode before writing code.**
- Flashcards for real-world ancient writing and languages, for example Egyptian hieroglyph basics,
  the Greek alphabet, Norse runes and Latin phrases.
- Short mythology entries (Egyptian, Norse, Greek, Arthurian and others) that link to the cards.
- Study sessions through the gate: dial a study "mission", review cards, file a report. Counts toward rank.
- Spaced repetition so cards come back when they're due.
- Content is original or based on public-domain facts, bundled with the app (no external APIs), and no
  copied text or artwork from the show. Learning progress stays in localStorage like everything else.

### More SGC flavour
- SG team assignments for missions (SG-1, SG-2, ...).
- A P3X-style planet designation for each mission.
- A daily briefing that greets the officer by rank and lists today's missions.
- Spoken-style call-outs while dialling ("Chevron one encoded…", "Chevron seven locked!").
- An "unscheduled off-world activation" alarm for overtime or aborts.

## Small fixes
- `tests/screenshots.js` sample data: give "Survey ruins on P3X-000" focus minutes that match its sessions
  (it shows 10 sessions but 0 min).

## Housekeeping
- Run `/simplify` and split `app.js` (about 1,100 lines) into smaller files once features settle.
- Try a pull-request workflow: Claude opens the PR, the owner reviews and merges on GitHub.

## Shipped
- Gate dialling focus timer, missions, reports, ranks, offline PWA.
- Dialling-computer console look, in-world alert panels, general screen frames, focus chart, gate chronometer.
- Manual wormhole close with red overtime, Abort mission with failure reports, numbered after-action
  reports that can be edited and deleted.
- Test suite, check hooks and the `/ship` release skill.
