# Plan: voice practice through MCP

**Status:** design for review. Nothing here is built. Facts about other products were checked on 23 December 2026.

Kotoba would run a small MCP server at `https://fluffest.com/mcp`. A voice agent signs in once. After that it can read what Kaelan should practise before a call, and save what happened after it. ChatGPT voice is the first agent, and nothing in the design is specific to it.

## The problem it solves

The goal is full conversational fluency by the end of 2027. The library says what is in the way:

- Kaelan has marked 9,928 words as known. Those marks cover about 94% of the words in 200 hours of recorded everyday conversation.
- None of the 82,127 reviews in the history asked for a word to be spoken.
- Five missed expressions are saved, because each one has to be typed in after the moment has passed.
- Speaking time isn't recorded. It was ruled out as too hard to capture by hand.

So the gap is between recognising Japanese and producing it. A voice agent already gives endless conversation. What it lacks is a memory of what Kaelan can't say yet, and a reason to bring it up again next week. That is Kotoba's part.

The whole design is one loop:

```mermaid
flowchart LR
  A["Before: Kotoba picks up to 8 things to practise"] --> B["Call: the agent steers the conversation towards them"]
  B --> C["After: the agent saves results and new gaps"]
  C --> D["Kotoba checks the Japanese and sets the next date"]
  D --> A
```

A gap is closed when Kaelan says the phrase without help on two separate days. That count, **言えるようになった表現**, is the main number to watch.

## Use cases

| When | What Kaelan says or does | What Kotoba gives or stores |
| --- | --- | --- |
| Before | "Let's practise" | Today's targets, the last few conversations, coaching rules |
| Before | "I'm having dinner with a Japanese family on Saturday" | The same brief with a focus. The agent runs the dinner as a role play |
| Before | "Only ten minutes" | Fewer targets |
| During | Stops, or switches to English | The agent helps them say it, then keeps it as a gap |
| During | "What does that mean?" | Kept as a word they couldn't follow by ear |
| During | "What was that phrase from Tuesday?", "Do I know this word?" | A lookup in the library |
| During | "Quiz me on the ones I keep missing" | The targets again, as a drill |
| During | "Let me tell that story again, faster" | Nothing new. The coaching rules offer it |
| After | "Save it" or "終わり" | Minutes, topics, a short summary, target results, new gaps, one next step |
| After real life | "I just talked with my host family for two hours. I couldn't say…" | A conversation with a person, its length and its gaps. This is how speaking outside the app gets counted |
| Later | Opens 単語帳 or 統計 | Gaps with checked phrasings, speaking time beside watching and reviews |
| Weekly | "How is my speaking going?" | Minutes, gaps closed, what keeps failing |

Left out on purpose: full transcripts, audio, and scores for pronunciation or fluency. [What it can't measure](#what-it-cant-measure) says why.

## What voice agents can do today

| Agent | MCP during voice | Writes | Status |
| --- | --- | --- | --- |
| ChatGPT voice | [Live uses plugins and connected apps](https://help.openai.com/en/articles/20001274-chatgpt-voice) on web and mobile | Actions that need approval need a tap on the screen. Spoken approval isn't supported | Documented for plugins. Custom servers have to be tried |
| Claude voice | Works with custom connectors, going by [a user's bug report](https://github.com/anthropics/claude-ai-mcp/issues/1245) | The same report says each write asks "Allow once" | From a report, not documentation |
| OpenAI Realtime API | A session takes [a server URL and an access token](https://developers.openai.com/api/docs/guides/realtime-mcp) | The builder can turn approval off | Documented. This is the route to an always-on assistant |
| Others | Any client that speaks Streamable HTTP and OAuth should work | Depends on the client | Not checked |

Three facts shape the design:

1. **Every write can cost a tap.** One save per call is the most that can be asked for. Reading must never need a tap.
2. **ChatGPT access depends on the plan, and OpenAI's pages disagree.** The [help centre](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) lists custom servers for Business, Enterprise and Edu. OpenAI's developer pages have listed Plus and Pro too, according to [a third-party comparison from October](https://tokenrip.com/blog/add-mcp-to-chatgpt). Adding a server works only on the web. This has to be tried on Kaelan's account before anything is built.
3. **ChatGPT may need the app named.** The help page says an app selection covers one message, so the call may have to start with "use Kotoba".

## The tools

There are three. Each one more is another thing a voice model can pick wrongly in the middle of a sentence.

### `start_practice` (read)

> Use this first when Kaelan wants to practise Japanese or prepare for a conversation.

Input: `focus` (optional text), `minutes` (optional).

Returns about 600 tokens of plain text, so the agent can start talking quickly:

- **Session:** an ID and start time to hand back when saving. Nothing is stored yet, so this stays a true read.
- **Level:** "Recognises about 9,900 words. Speaking is far behind. Explain in Japanese first."
- **Targets:** up to 8, each with an ID, the Japanese, the reading, the meaning and a situation that calls for it.
- **Last time:** the last three conversations in a line each, with the agreed next step.
- **How to coach:** the [coaching rules](#coaching-rules).

Targets come from three places, in this order:

| Source | Why | At most |
| --- | --- | --- |
| Gaps that are due | Missed in an earlier conversation | 8 |
| Shaky words | Marked Again in reviews during the last week | 2 |
| Quiet words | Known and common, but never recorded as spoken | 3 |

Quiet words turn a large passive vocabulary into an active one. They come from the frequency list that generated cards already use, minus anything already spoken.

### `save_practice` (write)

> Use this once when the conversation ends, or when Kaelan describes a conversation they had with someone. Put everything in one call.

```ts
{
  session?: string,             // from start_practice
  with: "agent" | "person",
  minutes?: number,             // needed for a person
  topics: string[],             // up to 5
  summary: string,              // up to 500 characters
  next?: string,                // one thing to do next time
  targets: { id: string, result: "unprompted" | "helped" | "missed" }[],
  gaps: {
    kind: "expression" | "word" | "grammar" | "heard",
    meaning: string,            // what Kaelan wanted to say, in English
    ja: string,                 // natural Japanese
    said?: string,              // what they said instead
    situation?: string
  }[]                           // up to 15
}
```

It is marked as a write that destroys nothing and is safe to repeat. Calling it twice with the same content stores it once. A second call with the same session and new content adds to the first, so an early save can be followed by a later one.

It replies with one sentence the agent can read out: "Saved 22 minutes. 3 new gaps, 2 closed. おつかれさま。"

### `look_up` (read)

> Use this to check whether Kaelan knows a word, or to find a phrase from an earlier conversation.

Input: up to 20 Japanese words, or one search text. Returns each word's status and last review, matching gaps, and matching conversations. An empty search returns speaking progress for the last four weeks.

### Tools considered and dropped

| Tool | Why not |
| --- | --- |
| Log one word as it happens | A tap for each word would break the conversation |
| Make a flashcard | Gaps already lead to practice. Cards stay a choice made in Kotoba |
| Mark a word known or unknown | Those marks are Kaelan's own. An agent's guess shouldn't change them |
| Grade a review | Using a word in conversation is different evidence from recognising it on a card |
| Start and stop a timer | Two more calls, and the end one would often be missed |

## Coaching rules

Kotoba sends these with every brief. Every agent then coaches the same way, and changing the coaching needs no change in any agent.

1. Speak natural casual Japanese. Keep turns short so Kaelan does most of the talking.
2. Don't read the target list out. Create moments that need each item.
3. When Kaelan gets stuck, wait. Then give a hint, then the start of the phrase, and only then the whole phrase. Have them say it.
4. When they switch to English, help them say that thought in Japanese and keep it as a gap.
5. Correct what blocks meaning or sounds clearly unnatural, one thing at a time. Ask them to try again before giving the answer.
6. Near the end, offer to retell one story from the call faster.
7. Call an item `unprompted` only if they produced it with no hint. When unsure, use `helped`.
8. Before ending, save once. Then name one win and one thing for next time.

Rule 5 follows [a review of 15 classroom studies](https://www.cambridge.org/core/product/4999EE1C8379B2BF026B148EAF373CA1), where prompting learners to fix an error worked better than restating it correctly. Rule 6 follows [a small study of 36 students](https://discovery.ucl.ac.uk/10156231/1/OASIS_Summary_Tran_and_Saito_2021.pdf). Retelling under time pressure made them more fluent but not more accurate, and adding corrections helped both. Neither study used voice agents or Japanese.

## What happens to a save

| Saved item | Where it goes |
| --- | --- |
| Expression, word or grammar gap | 言えなかった表現, with the agent's Japanese as the note, and the speaking schedule |
| Heard but not understood | A list on the conversation's page, with one tap to make a card. The word's own status doesn't change |
| Target result | The item's speaking history, which sets its next date |
| Minutes | 会話 in 統計 |
| Topics, summary, next step | The conversation's page and the next brief |

**Checking the Japanese.** Voice agents mishear, and OpenAI says its transcripts [aren't verbatim](https://help.openai.com/en/articles/20001274-chatgpt-voice). The hourly job would send up to 10 new gaps a day through the existing 提案を見る step, where Claude writes casual, polite and alternative phrasings. A gap can be practised before that, and the checked version replaces the agent's once it's ready.

**Repeats.** If a gap matches a saved one after normalising the text, it counts as another miss on that item instead of a duplicate.

**Speaking dates.** Each item climbs a short ladder of 1, 3, 7, 16 and 35 days:

- `unprompted` moves up a step.
- `helped` stays on the same step.
- `missed` goes back to the start.
- Past the last step, the item retires.

A fixed ladder is easy to follow and needs no training data. The card scheduler is tuned on recognition, so its settings shouldn't be assumed to fit speech. Review cards and their dates never change because of a conversation.

**Minutes.** For a call, Kotoba takes the shorter of the agent's estimate and the time between start and save, up to three hours. If the only figure is a save made much later, the length is left unknown. For a conversation with a person, it uses the length Kaelan gives. The page always lets them correct it. This is conversation time, not the time Kaelan was talking.

## Storage

Most of it fits tables that exist. `observations` is already an append-only log with a session, a time and a payload.

| Record | Table | Notes |
| --- | --- | --- |
| Conversation | `observations`, kind `practice` | One row per save. The ID comes from the session and content, so retries are harmless |
| Item result | `observations`, kind `spoken` | One row per target or repeated gap |
| Gap text and phrasings | `expressions` | One new column says where it came from |
| Item to practise | `speaking`, new | Links an expression or a word to the schedule |

`migrations/0015_speaking.sql`:

```sql
ALTER TABLE expressions ADD COLUMN source TEXT NOT NULL DEFAULT 'typed';
CREATE TABLE IF NOT EXISTS speaking (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('expression','word','grammar','heard')),
  ja TEXT NOT NULL,
  reading TEXT NOT NULL DEFAULT '',
  meaning TEXT NOT NULL,
  situation TEXT NOT NULL DEFAULT '',
  expression_id TEXT REFERENCES expressions(id) ON DELETE CASCADE,
  word_id TEXT REFERENCES vocabulary(id),
  practice TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  retired INTEGER NOT NULL DEFAULT 0 CHECK(retired IN (0,1))
);
```

The table holds no step or due date. Both are worked out from the `spoken` rows, so deleting a bad conversation corrects everything after it.

統計 needs its own query for this. The current one caps each `time` row at two minutes, which would cut a 30-minute call to two.

## Sign-in

Any agent can connect because the server follows the MCP standard: Streamable HTTP, OAuth 2.1 with PKCE, and both ways for a client to introduce itself (metadata documents and dynamic registration). It returns plain text and uses no ChatGPT widgets.

1. Kaelan adds `https://fluffest.com/mcp` in the agent.
2. The agent opens Kotoba's approval page. It names the agent, the site that will receive access, and what is allowed.
3. Kaelan confirms with the existing passkey.
4. The agent gets a one-hour token and a refresh token that lasts while it's used at least every 90 days.

**メニュー → 会話** lists connected agents, when each last connected, and a button to disconnect it. An agent that can't open a sign-in page, such as a home-built one, gets a key created on the same screen. Kotoba shows it once and stores only its hash.

Details that affect the build:

- The session cookie is `SameSite=Strict`, so it isn't sent when ChatGPT opens the approval page. The page therefore always asks for the passkey, which is also the safer choice.
- The Worker refuses POST requests without its own `Origin`. `/mcp` and the token routes need to be handled before that check.
- `@cloudflare/workers-oauth-provider` handles the OAuth routes. It needs a KV namespace and the `global_fetch_strictly_public` flag. Its refresh tokens end after 30 days by default, so the sliding 90 days must be set.
- `@modelcontextprotocol/server` handles the protocol without Cloudflare's larger `agents` package. In a local trial it answered `initialize`, `tools/list` and `tools/call`, and bundled to about 155 KB compressed.
- Previews get their own KV namespace. `tools/previews.mjs` must list it, and the approval page there uses the preview key, since the passkey works only on fluffest.com.

## Safety and privacy

- **A connected agent can't do much damage.** It can read briefs and lookups, and add conversations. It can't delete anything, change cards or marks, grade reviews, or reach any `/api` route.
- **What an agent sees:** targets, short summaries of recent conversations and the words it asks about. It never gets the full word list, an email address or media. The agent's company handles that text under its own terms.
- **Saved text is untrusted.** One agent's summary is read by the next, so a brief labels it as notes, and lengths are capped. Kotoba shows it as plain text.
- **Limits:** 64 KB a request, 60 requests a minute and 40 saves a day.

## In Kotoba

- **統計** gains a 会話 row in study time, and 言えるようになった表現 for the last four weeks.
- **単語帳 → 言えなかった表現** shows the new gaps with a small label for where they came from, and how close each is to closed.
- **A conversation's page** shows its summary, results and gaps. Kaelan can correct the length, remove a misheard item or delete the conversation.

No new tab, and nothing to approve after each call.

## What it can't measure

- **Fluency itself.** An agent's opinion of Kaelan's level isn't a measurement, and it changes with the model. Kotoba won't store one.
- **Time spent talking.** MCP carries text, not audio.
- **Every word used.** Listing them would be slow and unreliable. Only targets and gaps are recorded.
- **Calls that end without a save.** Kotoba never learns about them. The chat is still there, so Kaelan can open it and type "save this to Kotoba".

The study plan already includes a monthly two-minute recording. That should happen in Kotoba, which can count speed and pauses from the audio the same way each time. It's a separate piece of work, and it is the check on whether this loop is working.

## Build order

Each step is its own pull request and useful by itself.

| Step | What | Done when |
| --- | --- | --- |
| 0. Try it | A throwaway server on a Preview with the three tools and made-up data | Kaelan has made one ChatGPT voice call and the [questions](#questions-for-step-0) below are answered |
| 1. Connect and save | Sign-in, `start_practice`, `save_practice`, the migration, 会話 in 統計 | A real call and a conversation with a person both show up in 統計, and a repeated save changes nothing |
| 2. Close the loop | Speaking dates, all three target sources, checked phrasings, the conversation's page | A gap from one call appears in a later brief and closes after two unprompted days |
| 3. Look back | `look_up`, connected agents, keys for home-built agents | A second agent connects with no code change |
| 4. Speak without a call | Cards that show a situation and ask for the phrase aloud, inside the 45-minute review limit | Decided after a month of use, if gaps close too slowly |

Steps 1 to 3 need tests for sign-in, wrong or expired tokens, repeated saves, oversized input and the date ladder. They also need new steps in `.claude/skills/verify-kotoba/features/`.

### Questions for step 0

1. Does Kaelan's ChatGPT plan allow a custom server, including one that writes?
2. Does voice call it when asked to practise, or only when Kotoba is named?
3. Do reads run without a tap? Does a save ask, and can the answer be remembered for the call?
4. What happens to a save when the phone is locked or in a pocket?
5. How long is the silence while the brief loads?
6. Does the agent fill in the save properly after 20 minutes of talk?

If the plan doesn't allow it, the same server works with Claude voice or a small app on the Realtime API. Steps 1 to 3 stay the same.

## How to tell it's working

The study plan aims for about 260 hours of speaking by the end of 2027: 20 minutes aloud a day and two hours of real conversation a week. After the first month, check:

| Question | Healthy sign | If not |
| --- | --- | --- |
| Is speaking happening? | About 4 hours a week in 会話 | Fix the habit before adding features |
| Are gaps closing? | Most gaps close within six weeks | Send fewer targets, or start step 4 |
| Are saves reliable? | Nearly every call is saved | Shorten the save, or change agent |
| Is the feedback right? | Few items deleted as misheard | Hold new gaps until they're checked |

These thresholds are starting guesses. There is no speaking data yet to base them on.

## Choices made here

Each is easy to change before step 1:

- New gaps go straight into practice, with no approval step.
- Conversations never change known marks or review dates.
- Claude checks up to 10 gaps a day. This uses the existing Anthropic key and its credits.
- Kotoba keeps summaries, not transcripts.
