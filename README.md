# Kotoba

A single-owner Japanese review app. A Cloudflare Worker serves the passkey-protected UI and schedules reviews with FSRS. D1 holds the collection and review history. R2 stores private recordings and images.

## Development

Use Node 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm check
```

Development uses an in-memory SQLite collection with synthetic data. Restart the server to reset it. No `.env`, production credentials or deck files are required.

The React entry point composes features through their public index files. TanStack Router handles navigation. TanStack Query caches study data in memory and serializes grading and undo requests. Run `pnpm check` to check feature boundaries, strict TypeScript, tests and the production bundle.

## Review

Home (`/`) and review (`/review`) share an in-memory vocabulary index and review queue. Start a session from 今日の復習. Use the back arrow or Escape to leave without grading. Tap the middle to reveal. Tap the left or right side of the answer for Again or Good. Select a word for its reading and available pitch or audio. The pencil edits card text. Click outside to save or press Escape to cancel.

| Key | Action |
| --- | --- |
| Space | Reveal or grade Good |
| 1–4 | もう一度, 難しい, 正解, 簡単 |
| R | Replay the recording |
| ⌘Z or Ctrl+Z | Undo the last rating |

## Hosting

Cloudflare Workers Builds watches `main`. It runs `pnpm check` and deploys the checked bundle with `pnpm exec cf deploy --prebuilt`. Cloudflare holds the deployment token. GitHub Actions runs the same checks on pushes and pull requests.

The Worker uses the `DB` and `MEDIA` bindings in `cloudflare.config.ts`. Apply schema migrations in order on a fresh database. Existing databases retain their migration history.

For initial enrollment only, run `pnpm invite` in a private terminal with `CLOUDFLARE_ACCOUNT_ID`, `KOTOBA_D1_ID` and `CLOUDFLARE_API_TOKEN` set. The single-use link expires after 24 hours. Once enrolled, only the owner's passkey can sign in.
