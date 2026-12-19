# Kotoba

A Japanese listening and reading review app. Speaking practice is planned separately.

Use Node 24 and pnpm 11.25.0. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm dev
```

Try the sample cards or choose **Import**. Export Anki Notes in Plain Text with tabs, one note type and HTML/media references enabled. Select the matching local images and recordings together. Check the field mapping before loading. Only Sentence is required. Named columns for Target Word, Definitions, Screenshot and Sentence Audio are recognized automatically.

The front shows a scene when available and a replay button. Reveal the Japanese sentence and optional dictionary entry on the back. Sentence translations are ignored. Replay uses the selected recording or a local Japanese system voice when available. Common bracket annotations are stripped from spoken text. Full pitch rendering is pending.

Preview is temporary. Choose **Save to device** to store notes and matched media in IndexedDB. Imported text notes start with fresh schedules, so keep using Anki for previously scheduled cards until migration. Reimporting identical sentence, target and media filenames preserves the schedule. Text-only notes show the passage on the front. Media notes use listening mode.

**Today** opens the local FSRS queue with due reviews first and up to 15 new cards per local day. Show the answer, then rate recall. Reopen Today to check for newly due cards. **Words** imports a JSON array or a WordList array with manually selectable columns. It retains the original rows and source statuses. Replacing the word list leaves flashcards unchanged. Browser storage is local to this origin and can be cleared. Keep your originals.

## Review the December collection

Use Node 24, pnpm, Python 3 and Git LFS. After installing dependencies, run the following from the repository root.

```sh
git lfs pull
pnpm study
```

Open the printed loopback address in the same browser profile each time. This mode is specific to the December archive. The first launch fits FSRS-6 locally, regenerates the baseline under ignored private/ and reads matching media directly from the APKG. The original archive is opened read-only. Use pnpm dev for the separate sample app.

The converter keeps the source queue and due values. It anchors review days to the most recent active card's review day minus its due offset and uses a 04:00 Japan time rollover for Anki day numbers and model fitting. It keeps suspended cards out of practice. Learning steps due now come first, followed by due reviews in increasing order of predicted recall, then new cards. Ranking never moves a future review into today's queue.

The fitter splits by study day near the 80th percentile, scores cross-day predictions using only preceding history, and refits on all reviews if log loss and binned RMSE both improve. Default parameters remain in use for regular text imports. Run pnpm fit to recompute the private model.

The browser adds missing Anki IDs only. Subsequent ratings stay in IndexedDB at this origin. The D1 migration preserves the historical baseline separately. New ratings do not sync yet. Keep the original archive, and avoid parallel reviewing in Anki and Kotoba if you need one continuous history.

## Local source inventory and optional D1 staging

The baseline exports are public in `imports/2026-12-19/`. Install Git LFS and fetch the archive before inspecting it. Have Python 3 available for modern Anki metadata tables that require the unicase collation. Pass a path after any command to inspect a different local copy. Keep new personal data under ignored `private/`.

```sh
git lfs pull
```

```sh
pnpm inspect:anki
pnpm stage:source anki
pnpm stage:source migaku
```

These commands are local dry runs. The inspector streams the database from legacy and Zstandard APKG archives into temporary storage, opens it read-only and removes the temporary copy. It reports sizes, note types, templates and combinations of populated text, image and audio fields. Media detection uses field markup. The primaryMedia counts refer specifically to Sentence Audio and Screenshot. A word recording can count as audio even if a template never plays it. Inspect the report before choosing template mappings.

For optional **private source staging** only, set CLOUDFLARE_ACCOUNT_ID, KOTOBA_D1_ID and CLOUDFLARE_API_TOKEN in the local process environment. Use an account-scoped D1 edit token and the migrated kotoba-dev database. Never paste tokens into chat or commit them. The following commands send private records to that database, including note contents, review history, deck settings and raw word rows.

```sh
pnpm stage:source anki --apply
pnpm stage:source migaku --apply
```

Each file digest identifies a snapshot. An interrupted transfer can be rerun with the same file. Only snapshots with a verified row count receive a source_manifests entry. Anki integers are stored as decimal strings and binary columns as base64 objects. After applying migrations 0001 through 0003 once, staging both baselines and preparing the local collection, run `node tools/seed.mjs --apply` to populate the review tables. Existing IDs are left untouched. The staging command does not upload media to D1. Staging does not convert scheduling, publish a Worker or connect browser data to D1.

## Development

No environment variables, provider keys or database setup are needed. Use pnpm dev for local development. Run pnpm check before committing. It runs the source rules, Node tests, TypeScript checks and a production build into dist/.

See [HANDOFF.md](HANDOFF.md) for the architecture and next steps and [AGENTS.md](AGENTS.md) for contribution rules. Keep personal decks and reference files in the ignored private/ directory.

## Hosted review

The Worker at https://fluffest.com serves the signed-in review queue, ratings and vocabulary from D1. R2 is private. The media table maps archive filenames to byte ranges in content-addressed packs. The hosted app requires a network connection. Local preview and import remain available separately.

Run `pnpm build` to generate dist-worker/index.mjs. Bind DB to kotoba-dev and MEDIA to kotoba-media. Apply migration 0004 once before enrollment. Run `pnpm invite` with the D1 environment variables from the staging section in a private terminal to replace an unused invitation. Never commit or forward the generated URL. It expires after 24 hours and cannot enroll a second owner. There is no email or password reset. Sign-out revokes the current seven-day session.

GitHub source visibility and hosted access are independent. The original exports in this repository are publicly accessible.
