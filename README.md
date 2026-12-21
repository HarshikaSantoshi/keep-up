# Keep Up

A free, ultra-fast conversation helper for people who can't speak but can type or tap.

Spoken conversation runs at 100–150 words per minute. People who type to talk often manage 10–20. By the time the reply is typed, the moment has passed. Keep Up gives instant, editable suggestions — live captions of the other person, four tap-to-speak replies the moment they pause, and per-keystroke expansion of a few typed letters into full sentences — so people who type can keep their place in the conversation.

Built for the Fireworks Ultra-fast Buildathon (Dec 14–20, 2026) with OpenCode on Fireworks Nexus.

## Features

- **Live captions** — tap Listen and the other person's speech appears as live text (interim and final). Clear listening indicator, stop anytime. Where supported, recognition runs on-device.
- **Instant replies** — when the other person pauses (~600 ms of silence) or finishes a sentence, four varied replies appear as large numbered buttons (yes, no, a short detail, a question back). They stream in one by one; press 1–4 on a keyboard to pick one. The detail option only uses facts from your profile or stays general — the model never invents times, places, names or plans.
- **Your words, expanded** — type a few letters ("cof tmrw?") and watch three full sentences appear with every keystroke (120 ms debounce, stale requests cancelled).
- **Tap or press to speak** — a suggestion goes into the editable "About to say" bar; Enter or the Speak button speaks it with the browser's speech synthesis. Nothing is ever spoken automatically (optional "speak on tap" setting, off by default).
- **Quick phrases** — "Give me a moment, I'm typing", "Yes", "No", "Please repeat that", "I need help", plus your own. Always visible, fully offline.
- **Conversation strip** — a transcript of both sides; the last ~8 turns are the context sent for suggestions.
- **Profile** — name, people you talk to, preferred style, a few facts. Stored only in your browser (localStorage).
- **Latency meter** — an honest readout of the time from trigger to the first suggestion on screen.
- **Speed comparison toggle** — "Compare speeds" runs the same request on the Ultra-fast router and on a standard model (Kimi K3.1 Pro by default) side by side and shows both latencies, for the demo.
- **Hold the floor** — while you're typing, one tap on "Hold the floor" speaks "One second, I'm answering." so others wait.
- **Voice choice** — pick any voice your browser offers in Profile & settings, with a Test voice button.
- **Phone-friendly** — single-column layout, compact header, horizontally scrolling quick phrases, two-row say bar.

## Principles

- The user is in control — nothing is spoken automatically; everything is editable first.
- Speed is the product — target: first suggestions under 500 ms from trigger.
- Works without AI — quick phrases and plain type-plus-speak work even if the network is down.
- Private — no audio recorded or stored; only the text needed for suggestions is sent to the model; a visible listening light whenever the mic is on.
- Accessible first — large tap targets (56 px+), keyboard friendly, high contrast light/dark, visible focus, reduced motion respected.

## How it was built

Built with **OpenCode on Fireworks Nexus (Nexus Auto)** for the Fireworks Ultra-fast Buildathon, from `SPEC.md` through a test-first speed check (a tiny script measuring reply and expand modes before the app existed), the Day 1 core, and Day 2 polish.

The speed work was measured, not guessed: the live site was showing ~850 ms to the first reply, mostly serverless cold start. A tiny warm-up request on page load and on Listen tap wakes the function and its connection to Fireworks before it's needed, and the function was pinned to the Oregon region (`pdx1`) after measuring it against `iad1`, `sfo1` and the Edge runtime — taking the live warm median from ~410 ms to **~260 ms** to first suggestion. (The Edge runtime kept streaming working but measured slower, so it was reverted; see `DECISIONS.md`.)

The **Compare speeds** toggle runs the same request on the Ultra-fast router and on a standard model (Kimi K3.1 Pro) side by side — both labelled with their own time, e.g. "ULTRA-FAST 352 ms" vs "STANDARD MODEL 1292 ms" — so the demo shows why Ultra-fast matters.

## Tech

- Front end: a single `index.html` — plain HTML, CSS and JavaScript. No framework, no build step, no external assets.
- Server: one Vercel serverless function (`api/suggest.js`). The Fireworks API key stays server-side.
- AI: Fireworks Chat Completions (OpenAI-compatible), default model `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` with `reasoning_effort: "none"`, low temperature, small `max_tokens`, JSON output. Reply mode streams (SSE) so suggestions appear one by one, with a plain-JSON fallback if streaming fails (`FIREWORKS_STREAM=off` disables it).
- Latency work: the function is pinned to `pdx1` (Portland) in `vercel.json` — measured closest to Fireworks' API — and the page sends a tiny warm-up request on load and when Listen is tapped so the function is awake before it's needed.
- Speech in/out: browser Web Speech API (recognition) and `speechSynthesis` (speaking). No accounts, no database, no analytics.

## Setup

```bash
# 1. Get a key at https://fireworks.ai/account/api-keys
# 2. Create .env.local (see .env.example)
echo FIREWORKS_API_KEY=fw_your_key_here > .env.local

# 3. Run the local dev server (no dependencies needed)
node scripts/dev-server.mjs
# → http://localhost:3000
```

## Local testing

- `node scripts/test-fireworks.mjs` — calls the model directly in reply and expand mode and reports real response times (plain and streaming).
- `node scripts/test-api.mjs` — tests the local API end to end: streaming reply (time to each suggestion), the plain fallback, and flags any replies that might contain invented personal facts. Run the dev server first.
- `node scripts/test-live.mjs [url] [runs]` — measures first-suggestion latency on the deployed site (warm-up hit + N streaming runs, median).
- `node scripts/dev-server.mjs` — serves the app and `/api/suggest` locally with the key from `.env.local`.
- Or `npx vercel dev` for the real Vercel environment (requires a Vercel login and `vercel link`).

To test live captions you need a Chromium browser (Chrome or Edge) with mic permission. In Firefox or Safari, use "Or type what they said" — everything else works.

## Deploying to Vercel

1. Push this repo to GitHub.
2. Import it in Vercel (framework preset: Other; no build command, output directory `/`).
3. Add the environment variable `FIREWORKS_API_KEY` (and optionally `FIREWORKS_MODEL`, `FIREWORKS_COMPARE_MODEL`).

## Project layout

```
index.html               the whole app (HTML + CSS + JS, no build step)
api/suggest.js           serverless function: reply + expand suggestions (streaming reply, warm-up)
vercel.json              function region (pdx1, closest to Fireworks' API)
scripts/dev-server.mjs   zero-dependency local dev server
scripts/test-fireworks.mjs  latency test against the Fireworks API
scripts/test-api.mjs     end-to-end API test (streaming, fallback, fact-invention check)
scripts/test-live.mjs    first-suggestion latency measurement against a deployed site
SPEC.md                  the product spec
DECISIONS.md             design decisions and their reasons
```

## License

MIT — see LICENSE. © Harshika Santoshi.
