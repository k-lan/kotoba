# Kotoba

A single-owner Japanese review app. A Cloudflare Worker serves the passkey-protected UI and schedules reviews with FSRS. D1 holds the collection and review history. R2 stores private recordings and images.

## Development

Use Node 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm check
```

Development uses an in-memory SQLite collection with synthetic data. Restart the server to reset it. Production credentials are unnecessary for development.

The browser entry point composes features through their public index files. Run `pnpm check` to check feature boundaries, strict TypeScript, tests and the production bundle.

## Review

Tap the middle to reveal. Tap the left or right side of the answer for Again or Good. Select a word for its reading and available pitch or audio. The pencil edits card text. Click outside to save or press Escape to cancel.

| Key | Action |
| --- | --- |
| Space | Reveal or grade Good |
| 1–4 | Again, Hard, Good, Easy |
| R | Replay the recording |
| ⌘Z or Ctrl+Z | Undo the last rating |

## Hosting

The build produces `dist-worker/index.mjs`. Keep the Worker bindings `DB` and `MEDIA`. Apply schema migrations in order on a fresh database. Existing databases retain their migration history.

For initial enrollment only, run `pnpm invite` in a private terminal with `CLOUDFLARE_ACCOUNT_ID`, `KOTOBA_D1_ID` and `CLOUDFLARE_API_TOKEN` set. The single-use link expires after 24 hours. Once enrolled, only the owner's passkey can sign in.
