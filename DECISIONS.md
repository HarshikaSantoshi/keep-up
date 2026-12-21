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

## Live latency (measured on keep-up-with-me.vercel.app)

- **Before:** live first-suggestion time was ~850 ms as observed by the user; measured with `scripts/test-live.mjs`: cold hit **985 ms**, warm median **388 ms** over 5 runs, server-side model time 196–281 ms. The gap was cold-start of the serverless function (~700 ms on the first hit) — not the model.
- **Warm-up request:** the page fires a fire-and-forget `{mode:"warmup"}` POST on load and when Listen is tapped. The server makes a tiny 8-token model call (best-effort) so both the function instance and its keep-alive connection to Fireworks are awake before a real suggestion is needed. Costs ~8 tokens per warm-up, never blocks the UI.
- **Region measurement** (production deploys, warm streaming runs, median first-suggestion client-side / median server→model ms):
  - `iad1` (Vercel default): 410 ms / 261 ms
  - `sfo1`: 319 ms / 201 ms
  - `pdx1` (Portland): **261 ms / 179 ms** ← chosen, pinned in `vercel.json`
  - Fireworks' API resolves to AWS Global Accelerator + GCP US-West infrastructure, which matches pdx1 being fastest.
- **Edge runtime: tried and rejected.** Converted `api/suggest.js` to the Web-API Edge style (Request → Response, `TransformStream` for the SSE relay + done event, no Buffer/Node APIs), verified streaming locally and on prod. Edge kept streaming working, but warm median was **347 ms** with a 550 ms outlier (requests ran in the `sfo1` edge PoP) — slower than Node in `pdx1` (261 ms), so per the "only if it lowers latency" condition we reverted to Node + pdx1. The dev server was returned to the Node handler adapter.
- **After (live, Node + pdx1 + warm-up):** cold hit 657 ms (but the in-app warm-up absorbs this on page load, off the critical path), warm median **260 ms** over 7 runs (216–312 ms). ~3x better than the reported 850 ms on the critical path.
- **Deployment gotcha:** `keep-up-with-me.vercel.app` is owned by the Vercel project named `keep-up`, not `keep-up-with-me` (which holds `-three`). Linked the repo to `keep-up` so deploys actually reach the live URL.

## Day 2 features

- **Speed comparison toggle** — Kimi K3.1 Pro (`accounts/fireworks/models/kimi-k3p1-pro`) chosen as the standard model: measured 1.3–2.2 s for a reply vs ~0.3–0.6 s for Ultra-fast, and it followed the no-invented-facts rule in testing ("Let me check my plans"). The toggle runs the same request with `variant:"compare"` alongside the normal streaming request (separate AbortController, aborted on the next trigger) and shows its latency and suggestions in a subdued panel under the replies. Found and fixed a bug during testing: `fetchSuggestions` was dropping the `variant` field so the compare request hit the Ultra-fast model — verified fixed (compare now shows ~1.35 s vs ~0.59 s). In Compare mode the Ultra-fast replies are also labelled inline right above the buttons ("ULTRA-FAST 352 ms", green under 500 ms) to match the standard-model label, so both times are visible side by side; the label shows trigger → first Ultra-fast suggestion on screen.
- **Hold the floor** — a "Hold the floor" button in the sticky say bar speaks "One second, I'm answering." on one tap. It highlights while the user is typing in the expand or say inputs (focus/input events), so it's visible at the moment it's needed. Spoken text is added to the transcript like any spoken turn.
- **Voice choice** — Profile & settings now has a voice dropdown populated from `speechSynthesis.getVoices()` (English first, "Browser default" always available; repopulates on `voiceschanged`) plus a "Test voice" button that speaks a sample with the currently selected voice before saving. Stored as `voiceURI` in localStorage; falls back to the browser default if the saved voice disappears.
- **Phone layout (390×844, tested with headless Chrome via DevTools Protocol with true mobile emulation)** — found and fixed: horizontal page overflow from grid/flex children without `min-width: 0`; quick-phrase chips not wrapping and `+ Add` overlapping them; header growing to three rows. Fixes: grid columns use `minmax(0, …)`; compare toggle moved into the replies card head; header brand tagline and "& settings" hidden on phones so the top bar fits on one row; quick phrases become a single horizontally scrolling strip; say bar becomes a two-row grid (input full width, Speak + Hold side by side); cards/layout padding reduced; transcript shorter; dialogs scroll within the viewport. Verified `scrollWidth === innerWidth === 390`, zero JS errors, dialog fits (350 px wide), 25 voices listed in headless Chrome.
- **Note on CLI screenshots:** Chrome's `--screenshot` with `--window-size=390,844` clamps the layout viewport to the OS minimum window width (~500 px) and crops the image, which looks like overflow but isn't. Real mobile emulation needs `Emulation.setDeviceMetricsOverride` over the DevTools Protocol.

## Privacy

- **On-device speech recognition when available (`processLocally` on recent Chrome), with a clear notice when the browser's speech service is used instead** — spec requirement; the notice states honestly where audio goes; no audio is ever recorded or stored by Keep Up — Dec 18.
- **Profile, settings, phrases and the transcript live only in localStorage** — no accounts, no database, no analytics — Dec 18.

## Design

- **Warm paper-and-ink palette, serif display headings, no external fonts or assets** — calm, editorial feel for long use; nothing to download, so first paint is instant and it works offline — Dec 18.
- **Light and dark via `prefers-color-scheme` with high-contrast tokens; visible focus rings; 56 px+ tap targets; reduced-motion respected globally** — accessible-first spec requirements — Dec 18.
- **Suggestion buttons are the visual hero: 72 px tall, numbered badges, 2-column grid** — they're what the user taps most; the latency meter is deliberately small and honest, with mode and ms only — Dec 18.
- **Safe rendering: all dynamic text inserted via `textContent`, never `innerHTML`** — model output and speech text can never inject markup — Dec 18.
