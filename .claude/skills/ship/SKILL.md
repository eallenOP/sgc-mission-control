---
name: ship
description: Prepare the current branch of SGC Mission Control for release and merge it into main. Bumps the service-worker cache, runs the test suite, takes phone and desktop screenshots for review, and merges only after the user confirms. Use when the user types /ship or asks to ship, release or publish a change.
disable-model-invocation: true
---

# Ship a change to SGC Mission Control

Releasing means merging into `main`, which GitHub Pages serves to every device
the user has installed the app on. Follow these steps in order and stop at the
first problem. Report it in plain language instead of working around it.

## 1. Check the branch

- Run `git status` and `git branch --show-current`.
- If on `main` with uncommitted changes, create a branch first (`git checkout -b <short-descriptive-name>`).
  Never commit release work directly to `main`.
- If there is nothing to ship (no commits ahead of `main` and no uncommitted changes), say so and stop.
- Fetch the latest `main` (`git fetch origin main`) and see what is shipping: `git log --oneline FETCH_HEAD..HEAD`
  and `git diff --stat FETCH_HEAD`.

## 2. Bump the service-worker cache

Installed copies of the app only pick up new files when `CACHE` in `sw.js` changes.

- If any file listed in `FILES` in `sw.js` differs from `main`, check whether this branch already bumped the
  version (`git diff FETCH_HEAD -- sw.js`). If not, increase the number at the end of `CACHE`
  (for example `mission-control-v7` becomes `mission-control-v8`).
- If only tests, docs or `.claude/` files changed, leave it alone.

## 3. Run the tests

- Run `node --test`. All tests must pass.
- If any fail, stop and show the user which ones and why. Fix them only if the user asks.
- If Playwright is not installed (the browser tests can't start), tell the user the release can't be verified
  on this machine and ask whether to continue anyway.

## 4. Screenshots for review

- Run `node tests/screenshots.js <your scratchpad>/ship-shots`. It uses made-up sample data only.
- Look at every screenshot yourself. Check for overlapping or cut-off text, broken layout, anything off-theme,
  and anything that differs from what the change was meant to do.
- Send the user the most relevant ones for this change (usually 2 to 4) with a one-line caption each.

## 5. Commit and push the branch

- Commit any remaining changes (including the cache bump) with a clear message.
- Push the branch: `git push -u origin <branch>`.

## 6. Ask before merging

Summarise for the user in plain language, without jargon:
- what changes for them in the app,
- test results (number passed),
- anything you noticed in the screenshots.

Then ask: "Merge into main and go live?" Do not merge until they say yes,
unless their /ship request already said to merge.

## 7. Merge and confirm

- `git checkout main`, `git merge --ff-only <branch>`. If fast-forward is not possible, rebase the branch onto
  the latest `main`, re-run `node --test`, then merge.
- `git push origin main`.
- Tell the user it's live within a couple of minutes, and remind them that installed copies update after the
  app is opened once and then reopened.
