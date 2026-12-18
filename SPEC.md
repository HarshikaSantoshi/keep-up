# Keep Up: build spec

A free, ultra-fast conversation helper for people who can't speak but can type or tap.

Built for the Fireworks Ultra-fast Buildathon (Dec 14–20, 2026) with OpenCode on Fireworks Nexus. Deadline: Sunday, Dec 20, 11:59 PM PST.

## The problem

Spoken conversation runs at about 100–150 words per minute. People who type to talk (AAC users) often manage 10–20. By the time they've typed a reply, the conversation has moved on, so they get talked over, answered for or left out. AI apps that help cost $150–$380 or a monthly subscription, and many only run on specific iPads.

## Who it's for

- **Primary:** adults who lost speech but can read and tap: ALS, stroke with dysarthria, cerebral palsy, Parkinson's, after throat surgery or laryngectomy, nonspeaking autistic adults who type.
- **Also:** anyone temporarily without a voice, and the family, caregivers and therapists they talk with.

## Use cases to design and test for

1. Family dinner: several people, fast turns, casual.
2. Doctor's appointment: "Any pain since last week?"
3. Ordering at a café or pharmacy.
4. A class, meeting or video call (the laptop mic hears the other side).
5. Quick needs: "I need a break", "Please wait, I'm typing", "Please repeat that".

## Core principles

- **The user is in control.** Nothing is ever spoken automatically. Suggestions are only suggestions; the user can edit before speaking.
- **Speed is the product.** Suggestions must feel instant. Target: first suggestions on screen in under 500 ms from the trigger, and expansions updating with every keystroke.
- **Works without AI.** The quick-phrase buttons and plain typing plus speak work even if the AI or network is down.
- **Private.** No audio is recorded or stored. Only the text needed for suggestions is sent to the AI. A visible "listening" light whenever the mic is on.
- **Accessible first.** Large tap targets, keyboard and switch friendly, high contrast, visible focus, reduced motion respected.

## Features

### Must have (MVP)

1. **Live captions.** Tap "Listen" and the other person's speech appears as live text (interim and final results). Clear listening indicator. Stop anytime.
2. **Instant replies.** When the other person pauses (about 600 ms of silence) or a final result arrives, generate 4 short replies that fit the moment, deliberately varied: agree or yes, decline or no, a short detail, a question back. Show them as large numbered buttons (1–4).
3. **Your words, expanded.** A text box where the user types a few letters or keywords ("cof tmrw?"). With every keystroke (debounced about 120 ms, cancelling the previous request), show 3 full-sentence expansions that keep the user's meaning, in the context of the conversation.
4. **Tap or press to speak.** Tapping a suggestion (or pressing 1–4) puts it in an editable "about to say" bar; Enter or the Speak button speaks it with the browser's speech synthesis. Option in settings: speak immediately on tap, off by default.
5. **Quick phrases.** Always-visible buttons: "Give me a moment, I'm typing", "Yes", "No", "Please repeat that", "I need help", plus a few the user adds. These work offline.
6. **Conversation strip.** A scrolling transcript of what others said and what the user said, which is also the context sent for suggestions (last ~8 turns).
7. **Profile.** Name, a few people they talk to, how they like to sound (short and casual, or polite and full sentences), and a few facts they're happy to have used (e.g. "vegetarian", "I use a wheelchair"). Stored only in the browser (localStorage).
8. **Latency meter.** Small, honest display of how long the last suggestion took (ms from trigger to first suggestion on screen).

### Nice to have (if time)

9. **Speed comparison toggle** for the demo: Ultra-fast vs a standard model, with both latencies shown.
10. **Voice choice** from the browser's available voices, with a test button.
11. **Hold-the-floor:** while the user is typing, a single tap plays "One second, I'm answering" so others wait.
12. **Switch scanning** (highlight moves through the 4 replies; one key selects).

## Tech

- **Front end:** a single `index.html` with plain HTML, CSS and JavaScript. No framework, no build step.
- **Server:** Vercel serverless functions in `api/`. The Fireworks key stays server-side (`FIREWORKS_API_KEY`).
- **AI:** Fireworks Chat Completions, OpenAI-compatible. Default model `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` (GA, tested at about 1.5 s for a full bill reading in another project), with `reasoning_effort: "none"`, low temperature, small `max_tokens` (about 200), JSON output. Model configurable with `FIREWORKS_MODEL`; comparison model with `FIREWORKS_COMPARE_MODEL`.
- **Endpoints:**
  - `POST /api/suggest` with `{ mode: "reply" | "expand", turns: [...], typed?: "...", profile: {...} }`, returns `{ suggestions: ["...", "...", ...], ms }`. Consider streaming if it measurably shortens time to first suggestion.
  - Requests must be cancellable from the browser (AbortController) so typing never queues stale requests.
- **Speech to text:** the browser's Web Speech API with interim results. Where supported (recent Chrome), use on-device recognition so audio doesn't leave the device; otherwise say clearly in the UI that the browser's speech service is used. Show a friendly message in browsers without speech recognition (typing still works).
- **Text to speech:** the browser's `speechSynthesis`.
- **Limits:** basic per-IP rate limit on the API; cap input sizes.
- **No accounts, no database, no analytics.**

## Prompting the model

- Write as the user, in first person, short enough to say aloud (usually under 15 words).
- Use the profile's style and facts only; never invent personal facts, medical details, names or commitments.
- Reply mode: 4 varied options (yes, no, detail, question back), all relevant to the last thing said.
- Expand mode: keep the user's meaning and words; don't add new information; 3 options from most literal to slightly fuller.
- Return only JSON.

## Design

Calm and clear, built for long use: large type for captions and suggestions, high contrast in light and dark mode, generous tap targets (at least 56 px), no tiny text for anything important. The suggestion buttons are the hero. Avoid generic template looks.

## Demo video (required for submission)

About 2–3 minutes:

1. **The problem:** conversation at 100–150 wpm vs 10–20 for typing to talk.
2. **The walkthrough:** what Keep Up does, how it's built, and how OpenCode on Fireworks Nexus was used to build it.
3. **The live demo:** a real back-and-forth: someone asks a question, replies appear instantly, a tap speaks one; then typing "cof tmrw?" and watching sentences appear per keystroke; the latency meter on screen (and the Ultra-fast vs standard toggle, if built).
4. **"My favorite feature about Fireworks Nexus is…"** with an example from the build.

## Submission checklist

- [ ] Live URL and public GitHub repo
- [ ] Demo video
- [ ] Builder and track info, coding agent (OpenCode) and Nexus model option (Nexus Auto)
- [ ] Redacted Nexus dashboard screenshot
- [ ] README, DECISIONS.md, LICENSE (MIT)

## Milestones

- **Day 1 (Dec 19):** captions, reply suggestions, expansion, speak, quick phrases, profile, latency meter. Deployed.
- **Day 2 (Dec 20):** polish, accessibility pass, comparison toggle, real-world tests with all five use cases, README, demo video, submit before the deadline.
