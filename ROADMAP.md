# Roadmap

Ideas agreed with the owner but not built yet, roughly in priority order.
Move items to "Shipped" when they go live, and add new ideas as they come up.

## Next

### Archive follow-ups
- More decks (Phoenician, Linear B, Ogham).
- Bring a missed card back later in the same session.
- Mention study sessions in the Rank screen's points line.

### More SGC flavour
- SG team assignments for missions (SG-1, SG-2, ...).
- A P3X-style planet designation for each mission.
- A daily briefing that greets the officer by rank and lists today's missions.
- Spoken-style call-outs while dialling ("Chevron one encoded…", "Chevron seven locked!").
- An "unscheduled off-world activation" alarm for overtime or aborts.

### iPhone home-screen app feel
**Status: built on branch `claude/funny-edison-jtgsit`, waiting for `/ship`.** iOS full-screen meta tags with a
translucent status bar, a PNG home-screen icon (iOS ignores SVG), 16px form fields on touch screens so iOS stops
zooming in, and no double-tap zoom, bounce scrolling or long-press text selection on controls.
After shipping, delete the old home-screen icon and add it again, because iOS reads these settings only when the
icon is added.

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
- Dr Jackson's Archive: Greek, rune, hieroglyph and Latin flashcards with spaced repetition, 14 linked myths,
  and study sessions through the gate worth 1 pt.
