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

## Vocabulary and sentence mining

Listening prompts start with audio alone. Tap the image icon for a hint. The answer shows the scene. Tap a word and choose 用例・履歴 for up to five other sentences and historical ratings by skill. The numerator counts Hard, Good and Easy. An example can contain a different sense of the same word.

Vocabulary identity is spelling plus dictionary reading. A missing reading resolves only when the spelling is unique. Each context preserves its original JSON. Occurrence position -1 identifies a study target. Other positions index tokens. A mention alone never inherits a grade. The initial deck version represents the earliest available card text, including for older reviews. Subsequent edits create versions at review sequence boundaries. Undo removes the rating from word history while retaining the original evidence.

### Miner contract

Send a same-origin authenticated POST to `/api/events` with a JSON array of 1–50 records, at most 64 KiB total. Split long tracks by cue. Use stable IDs for retries. The first write wins per ID within contexts or observations. The response reports the number inserted. Use a fresh ID and a previous ID reference when reanalyzing a cue. Keep full media and large subtitle files private, with object keys and hashes in the payload. The endpoint stores metadata and raw cue content. It does not upload files.

```json
[
  {
    "kind": "context", "id": "episode-1:ja:42:v1", "source": "episode-1",
    "sentence": "雨が降った。", "original": "<i>雨が降った。</i>",
    "track": "ja", "cue": 42, "startMs": 52000, "endMs": 53700,
    "speaker": "A", "analysisVersion": "v1",
    "tokens": [["雨","あめ","a"], "が", ["降った","ふる","","","","降る"], "。"]
  },
  {
    "kind": "exposure", "id": "watch-1:42", "session": "watch-1",
    "at": 1780000000000, "context": "episode-1:ja:42:v1",
    "mode": "listening", "subtitles": "ja", "speed": 1, "playedMs": 1700
  }
]
```

Context records require id, source, sentence and tokens. Use up to 512 strings or arrays of strings ordered by surface, dictionary reading, pitch, gloss, clip and lemma. Only surface is required. Keep unknown readings empty. Optional fields include target, targetReading, targetAccent, audio and image. Preserve offsets, morphology, senses, confidence, adjacent cue IDs, source or generation details and analyzer outputs as additional JSON fields. Never include secrets or signed URLs.

Other records require id, session, kind and at (Unix milliseconds). Emit exposure only on playback or reading. Record pauses, replays, subtitle changes, lookups and mining decisions independently. Importing a sentence alone says nothing about comprehension. UI observations are best effort. A successful grade stores its own attempt evidence atomically with the review, including active time to reveal, hint timing (-1 if unused), front and back replay counts, lookups and wall timestamps. Only explicit ratings and undo change scheduling.

### Word explorer

In 単語 → 一覧, tap a word for the reading or its chevron for examples, playback and review history. The list shows successes out of the latest five ratings. 苦手 flags at least two Again or two Hard ratings. 要確認 highlights three or more recent ratings without Again alongside repeated help or poor transfer to other clips. 安定 requires five consecutive Good or Easy ratings without that flag. These are screening rules. FSRS estimates apply to individual scheduled cards. They cannot establish conversational fluency.

聞き取り offers up to twelve ungraded listening checks. It favors words that have gone longest without a check, then recent difficulty. It skips original target sentences and audio keys, favors unused examples, and records separate self-assessments. 傾向 compares recent outcomes with hints and replays. A slow review or a lookup alone never changes a due date.

字幕 saves a UTF-8 SRT in the private database in batches. Reopening the same file retries missing cues using stable IDs. Raw cue blocks, speakers, timestamps, candidate patterns and token arrays are retained. The reader matches the personal vocabulary and observed inflections. Suggestions prioritize one likely unfamiliar or weak term, repeated in the source. Segmentation, speaker labels and grammar patterns are approximate. A transcript row at least 80% visible for 1.8 seconds counts once per open transcript. With 動画を開く, select a browser-playable file locally and tap timestamps to seek. Only visible, unmuted playback covering at least 70% of a cue counts as a listening exposure. Neither signal proves comprehension. Video bytes stay local.

Migration 0008 normalizes derived readings where the vocabulary confirms the kana variant and adds single targets with explicit readings. Multi-target annotations use positions below -1. They link examples without assigning a combined grade to each word. The attempts table projects review timing and assistance data and follows undo. Keep migrations in sequence before deployment.
