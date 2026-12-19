# Kotoba

A personal Japanese listening and speaking trainer. This first slice previews audio-first cards locally.

Use Node 24 and pnpm 11.25.0. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm dev
```

Open the local URL. Try the three samples or expand **Preview my Anki cards**. Export a small selection as Anki Notes in Plain Text, tab separated, one note type. Pick the file and choose the Japanese and meaning columns using the first note as a guide. Select the matching sound files separately. The first sound tag on each row wins. Without a match the player tries a local Japanese system voice.

This is a read-only preview. Markup is stripped, empty pairs are skipped, and refreshing clears the import. No package import, scheduling, persistent storage, remote API or sync yet. Large or mixed exports may require preprocessing. The sample styling is temporary.

## Development

No environment variables, provider keys or database setup are needed. Use pnpm dev for local development. Run pnpm check before committing. It runs the source rules, Node tests, TypeScript checks and a production build into dist/.

See [HANDOFF.md](HANDOFF.md) for the architecture and next steps and [AGENTS.md](AGENTS.md) for contribution rules. Keep personal decks and reference files in the ignored private/ directory.
