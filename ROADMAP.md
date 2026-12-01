# Roadmap

Ideas agreed with the owner but not built yet, roughly in priority order.
Move items to "Shipped" when they go live, and add new ideas as they come up.

## Next

### Dr Jackson's Archive: language and mythology study
A study section in the spirit of Dr Jackson's research notes.
**Status: v1 built on branch `claude/zealous-hawking-5msbhr`, waiting for `/ship`.** It has four decks (Greek, Elder
Futhark runes, Egyptian one-sound hieroglyphs, Latin phrases), 14 myths, Leitner spaced repetition, and study sessions
that dial the gate and earn 1 pt. Runes and hieroglyphs use Unicode and system fonts, with a text fallback.
Possible follow-ups: more decks (Phoenician, Linear B, Ogham), and bringing a missed card back later in the same session.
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

## Housekeeping
- Run `/simplify` and split `app.js` (about 1,200 lines) into smaller files once features settle. The Archive already
  lives in its own `archive.js`, which shows the pattern.
- Try a pull-request workflow: Claude opens the PR, the owner reviews and merges on GitHub.

## Shipped
- Gate dialling focus timer, missions, reports, ranks, offline PWA.
- Dialling-computer console look, in-world alert panels, general screen frames, focus chart, gate chronometer.
- Manual wormhole close with red overtime, Abort mission with failure reports, numbered after-action
  reports that can be edited and deleted.
- Test suite, check hooks and the `/ship` release skill.
