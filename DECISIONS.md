# Decisions

A living log of the choices behind Keep Up, kept up to date as the build progresses. Format: decision — reason — date.

## Measured before building

- **Wrote `scripts/test-fireworks.mjs` before the app** — the whole product is speed, so we verified the target with real calls before committing to a design — Dec 18.
- **Real measurements (first run, `deepseek-v4p1-flash-1017-ultrafast`, `reasoning_effort: none`, JSON output, max_tokens 200):**
  - reply mode, plain (non-streaming): **652 ms** total
  - reply mode, streaming: **442 ms** total, **412 ms** to first token
  - expand mode, plain: **301 ms** total
  - expand mode, streaming: **423 ms** total, **392 ms** to first token
  - Conclusion: the <500 ms target for time-to-first-suggestion is reachable. Server-side model time is ~300–650 ms; the end-to-end number depends mostly on network. Cold first request is slower; follow-ups are faster.
  - Later runs through the full stack (`/api/suggest`): reply mode 606 ms and 888 ms server-side, expand mode 356–387 ms — reply-mode latency varies noticeably between calls. If real-world reply times settle above 500 ms, switch reply mode to streaming with incremental JSON parsing (the test script already measures it; see the non-streaming decision below).

## Architecture

- **Single `index.html`, no framework, no build step** — spec requirement; also zero-install, fast to load on any device, and easy to host anywhere — Dec 18.
- **One serverless function `api/suggest.js` handling both `reply` and `expand` modes** — both modes share prompt construction, sanitisation and the model call; one endpoint keeps the client simple and the surface small — Dec 18.
- **Zero-dependency Node throughout (no npm packages)** — everything needed (fetch, http server, .env parsing) is built into modern Node; avoids dependency questions entirely — Dec 18.
- **Local dev via `scripts/dev-server.mjs` instead of requiring `vercel dev`** — lets anyone test the real API path in one command without a Vercel login; the handler is written with plain Node `req`/`res` so the same file runs on Vercel and locally — Dec 18.
- **Streaming now used for reply mode; expand mode stays plain** — Dec 18 (supersedes the "non-streaming for Day 1" decision below). The server relays the model's SSE stream verbatim and appends a final `keepup_done` event with server-side timing. The browser parses the partial JSON incrementally and shows each suggestion the moment its closing quote arrives, so buttons fill in one by one. The latency meter now measures trigger → first suggestion on screen. If anything about the stream fails (non-OK status, wrong content type, empty stream, mid-stream break), the client silently retries once with the plain JSON path — the original implementation is kept intact as that fallback. `FIREWORKS_STREAM=off` disables streaming server-side for testing the fallback.
  - Measured with "Do you wanna grab dinner tonight?": first suggestion complete at **415 ms** client-side (333 ms server), full stream 416 ms; plain fallback run 596 ms — streaming beats plain on the first suggestion. Note the model often delivers most chunks at once, so the real win is robustness plus earlier first suggestion, not always four staggered arrivals.
- **Non-streaming model responses for Day 1 (original decision)** — measured streaming vs non-streaming (see above): streaming helps reply mode (~200 ms earlier first token) but requires partial-JSON parsing to show suggestions before the object is complete. Plain responses are fast enough at the measured latencies, and much simpler and more robust. *Revisited the same day: streaming added for reply mode.*
- **In-memory per-IP rate limit (90 req/min) in the function** — good enough for a free tool with no accounts; honest caveat: serverless instances don't share memory, so the true limit is per-instance — Dec 18.
- **Strict input caps server-side (16 KB body, 8 turns × 400 chars, 200-char typed text, bounded profile fields)** — keeps prompt size and cost predictable and blocks abuse; mirrors the spec's "cap input sizes" — Dec 18.
- **`variant: "compare"` supported in the API (routes to `FIREWORKS_COMPARE_MODEL`) but not yet exposed in the UI** — leaves the Day-2 speed-comparison toggle a pure front-end change — Dec 18.

## Interaction design

- **Nothing is ever spoken automatically; tapping a suggestion fills the editable "About to say" bar first** — the user is in control is a core principle; "speak immediately on tap" exists as an explicit opt-in setting, off by default — Dec 18.
- **Pause detection = 600 ms of silence on interim text, plus immediate trigger on final recognition results** — interim draft is used as context without being committed to the transcript, so pause-triggered suggestions don't duplicate when the final result lands — Dec 18.
- **Interim speech is shown as a live draft, not committed to the transcript** — avoids duplicated/edited text in the transcript when the recognizer revises; committed final text and the live draft coexist cleanly — Dec 18.
- **Expansion debounce 120 ms with AbortController cancellation** — per spec; typing never queues stale requests — Dec 18.
- **Keys 1–4 select reply suggestions (ignored while typing in a field or a dialog is open)** — keyboard users get one-press replies without reaching for the mouse — Dec 18.
- **Quick phrases live in a sticky ribbon under the header, always visible** — the spec's "always visible"; they work fully offline as an AI-free fallback — Dec 18.
- **"Or type what they said" input in the conversation card** — gives a path for browsers without speech recognition (Firefox/Safari), for mic-blocked situations, and for private settings; it also triggers replies like a final caption would — Dec 18.

- **Reply mode must never invent specific personal facts** — the reply prompt now explicitly forbids invented times, dates, places, names, prices and plans; the "detail" option must either use a profile fact or stay general (e.g. "Let me check my plans"). Tested with "Do you wanna grab dinner tonight?" in 6 runs (3 with a profile containing "vegetarian", 3 with an empty profile): all runs clean — with a profile the detail was "I'm vegetarian, remember?", with an empty profile it was "Let me check my plans first." Never a specific time, place or plan — Dec 18.

## Privacy

- **On-device speech recognition when available (`processLocally` on recent Chrome), with a clear notice when the browser's speech service is used instead** — spec requirement; the notice states honestly where audio goes; no audio is ever recorded or stored by Keep Up — Dec 18.
- **Profile, settings, phrases and the transcript live only in localStorage** — no accounts, no database, no analytics — Dec 18.

## Design

- **Warm paper-and-ink palette, serif display headings, no external fonts or assets** — calm, editorial feel for long use; nothing to download, so first paint is instant and it works offline — Dec 18.
- **Light and dark via `prefers-color-scheme` with high-contrast tokens; visible focus rings; 56 px+ tap targets; reduced-motion respected globally** — accessible-first spec requirements — Dec 18.
- **Suggestion buttons are the visual hero: 72 px tall, numbered badges, 2-column grid** — they're what the user taps most; the latency meter is deliberately small and honest, with mode and ms only — Dec 18.
- **Safe rendering: all dynamic text inserted via `textContent`, never `innerHTML`** — model output and speech text can never inject markup — Dec 18.
