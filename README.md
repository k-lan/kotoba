# Kotoba

A personal Japanese listening and speaking trainer. This first slice previews audio-first cards locally.

Use Node 24 and pnpm 11.25.0. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm dev
```

Try the sample cards or choose **Import**. Export Anki Notes in Plain Text with tabs, one note type and HTML/media references enabled. Select the matching local images and recordings together. Check the field mapping before loading. Only Sentence is required. Named columns for Target Word, Definitions, Screenshot and Sentence Audio are recognized automatically.

The front shows a scene when available and a replay button. Reveal the Japanese sentence and optional dictionary entry on the back. Sentence translations are ignored. Replay uses the selected recording or a local Japanese system voice when available. Common bracket annotations are stripped from spoken text. Full pitch rendering is pending.

This preview keeps imported notes in memory until refresh. It does not import packages, update schedules or sync.

## Development

No environment variables, provider keys or database setup are needed. Use pnpm dev for local development. Run pnpm check before committing. It runs the source rules, Node tests, TypeScript checks and a production build into dist/.

See [HANDOFF.md](HANDOFF.md) for the architecture and next steps and [AGENTS.md](AGENTS.md) for contribution rules. Keep personal decks and reference files in the ignored private/ directory.
