# Technical direction

Kotoba is a Japanese listening and speaking trainer. Keep the first review fast on mobile and desktop. The static client runs independently of server startup. No credentials or remote services are required.

## Current architecture

Use Node 24, pnpm 11.25.0, Vite 7 and TypeScript 5.9. The client uses browser APIs directly. Papa Parse loads on file selection. Avoid adding a framework until a feature justifies the runtime cost.

The Dune-inspired convention here is independent vertical features. The page supplies markup and styles. Only src/main.ts connects feature entry points, passing typed callbacks and a checked DOM lookup. Each feature owns its behavior, data types and UI events. Anki handles mapping and passes plain cards and media to the review feature. Flashcards owns navigation, answer visibility, audio and cleanup. No global store or sibling imports.

## Next steps

1. Compare the preview with sanitized Anki front and back references, templates, styling and synthetic notes. Verify field order, reading visibility, playback, sentence versus word audio and layout before changing defaults. Never execute imported scripts.
2. Add Migaku vocabulary mapping separately. Preserve source identifiers and scheduling history. Keep listening and situation-to-Japanese production progress separate.
3. Evaluate local IndexedDB storage, an append-only review log, FSRS scheduling and an installable PWA. Design stable IDs before sync.

## Deferred options

Consider Cloudflare Workers with optional Hono, D1 for structured data and R2 for media when sync or generation needs a backend. Keep provider keys server-side. Decide authentication and spending limits before connecting generation services. Prefer original recordings. Evaluate Claude for generation, Grok for speech synthesis and Whisper for transcription. None are required by the preview.
