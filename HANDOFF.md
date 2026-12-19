# Technical direction

Kotoba is a Japanese listening and speaking trainer. Keep the first review fast on mobile and desktop. The static client runs independently of server startup. No credentials or remote services are required.

## Current architecture

Use Node 24, pnpm 11.25.0, Vite 7 and TypeScript 5.9. The client uses browser APIs directly. Papa Parse loads on file selection. Avoid adding a framework until a feature justifies the runtime cost.

The Dune-inspired convention here is independent vertical features. The page supplies markup and styles. Only src/main.ts connects feature entry points, passing typed callbacks and a checked DOM lookup. Each feature owns its behavior, data types and UI events. Anki handles mapping and passes plain cards and media to the review feature. Flashcards owns navigation, answer visibility, audio and cleanup. No global store or sibling imports.

## Next steps

1. Keep sentences comprehensible without translation. Word glosses are optional. Verify pitch indicators, reading visibility and autoplay against templates before implementing them. Never execute imported scripts.
2. Verify the actual Migaku schema and Anki template variants before mapping staged records. Preserve source identifiers, deck presets and scheduling history. Keep speaking practice separate.
3. Local IndexedDB, an append-only rating log and FSRS are implemented. Add authenticated sync and an installable PWA after reconciling source and local identities.

## Deferred options

The kotoba-dev D1 database has the versioned SQL migrations in migrations/. Cloudflare Workers with optional Hono and R2 media remain deferred. Keep provider keys server-side. Decide authentication and spending limits before connecting generation services. Prefer original recordings. Evaluate Claude for generation, Grok for speech synthesis and Whisper for transcription. None are required by the preview.

## Local migration references · 2026-12-19

On the owner's Mac, start with the read-only Japanese WordList at `~/kotoba/private/migaku-vocabulary-starting-point-2026-12-19.json` (11,163 rows, all columns preserved, 9,897 known, 1,262 ignored and 4 tracked unknown). The adjacent `.txt` records selection and provenance. The owner reports that `~/Documents/Skydive/naisu v2.apkg` passed archive integrity checks and includes scheduling, deck presets and media. Both sources are local only. Verify the actual schema before migration and leave the originals unchanged.
