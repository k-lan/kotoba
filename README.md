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

## Sentence mining

Open **＋ 例文を追加** on Home or visit `/mine`. Write a card with optional MP3 and image attachments, or drop an MKV (up to 8 GiB) and an optional subtitle file. Video mining requires FFmpeg and ffprobe on the computer playing the episode.

- **Development** starts the local helper with `pnpm dev`. The sample vocabulary contains only two entries. New cards and media disappear when the dev server restarts.
- **Hosted app** uses `pnpm mine` (or `node tools/mining/host.mjs`) in the checkout on the same computer. Keep it running during playback and allow the browser's local connection prompt. The helper listens on 127.0.0.1:47183 and accepts the hosted app's origin. Close it with Ctrl+C.
- Check the audio and subtitle menus. Japanese dialogue is preferred over dubs and commentary. **字幕を追加** loads SRT, VTT, ASS or SSA, including Shift JIS. Positive offsets delay the text. Image-based tracks need a text subtitle file. Try **互換モード** if the browser cannot play the source codecs. Conversion to H.264/AAC can take several minutes.
- Search the transcript, click a timestamp to jump, use **←** or **→** to move by line, **R** to replay and **M** to mine. **行ごとに停止** pauses after each line. Without subtitles, pause and mine the last five seconds.
- **未習得に下線** underlines likely unknown words in captions and the transcript. Click an underlined word in the transcript to prefill the target. The vocabulary feature segments Japanese with `Intl.Segmenter` and matches normalized terms, readings and compounds against the cached list. Known and ignored matches stay unmarked. Inflections, names and ambiguous readings can be misclassified.
- Preview the actual audio and frame, adjust the clip (up to 60 seconds), or join the next line. Select sentence text to fill the target. Save with **⌘/Ctrl + Enter**. The authenticated API stores the note, media ranges and fresh FSRS schedule in D1 and the attachments in R2. Keep the full form under 8 MiB.

The MKV stays on the local computer. Allow free space for a temporary copy plus an MP4 under ignored `private/mining-*`. The helper removes its files on close or after three hours without requests. Forced termination can leave temporary files behind. Only card fields and selected attachments go to the hosted API.

### Source boundaries

The mining model uses seconds for cues, clip bounds and frame times. A source supplies a duration and a cancellable capture function. Local track selection, playback and FFmpeg belong to the MKV adapter. Future browser integrations can supply their own playback controls, cues and capture implementation, reusing the editor and creation API. The app entry point connects Vocabulary, Mining and Study. The Worker stores a card's media in one pack using the existing range reader. No schema migration is needed.

## Hosting

Cloudflare Workers Builds watches `main`. It runs `pnpm check` and deploys the checked bundle with `pnpm exec cf deploy --prebuilt`. Cloudflare holds the deployment token. GitHub Actions runs the same checks on pushes and pull requests.

The Worker uses the `DB` and `MEDIA` bindings in `cloudflare.config.ts`. Apply schema migrations in order on a fresh database. Existing databases retain their migration history.

For initial enrollment only, run `pnpm invite` in a private terminal with `CLOUDFLARE_ACCOUNT_ID`, `KOTOBA_D1_ID` and `CLOUDFLARE_API_TOKEN` set. The single-use link expires after 24 hours. Once enrolled, only the owner's passkey can sign in.
