import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

function loadEnv(path) {
  const env = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i === -1) continue;
    env[trimmed.slice(0, i).trim()] = trimmed.slice(i + 1).trim();
  }
  return env;
}

const env = loadEnv(new URL("../.env.local", import.meta.url));
const API_KEY = env.FIREWORKS_API_KEY;
const MODEL =
  env.FIREWORKS_MODEL ||
  "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast";

if (!API_KEY) {
  console.error("FIREWORKS_API_KEY missing in .env.local");
  process.exit(1);
}

const SYSTEM_PROMPT = `You are Keep Up, a conversation helper for someone who cannot speak but can type or tap.
Write replies as the user, in first person, short enough to say aloud (usually under 15 words).
Use only the profile's style and facts; never invent personal facts, medical details, names or commitments.
Return ONLY JSON: {"suggestions":["..."]}.
Reply mode: 4 varied options (yes/agree, no/decline, a short detail, a question back), all relevant to the last thing said.
Expand mode: keep the user's meaning and words; don't add new information; 3 options from most literal to slightly fuller.`;

const profile = {
  name: "Sam",
  style: "short and casual",
  people: ["Mum", "Dr Patel"],
  facts: ["vegetarian", "I use a wheelchair"],
};

const turns = [
  { role: "other", text: "Are you coming to dinner tomorrow night?" },
];

const cases = [
  {
    mode: "reply",
    user:
      "Mode: reply\nTurns (oldest first):\n" +
      JSON.stringify(turns) +
      "\nProfile:\n" +
      JSON.stringify(profile) +
      "\nReturn exactly 4 suggestions as JSON.",
  },
  {
    mode: "expand",
    user:
      "Mode: expand\nTurns (oldest first):\n" +
      JSON.stringify(turns) +
      "\nProfile:\n" +
      JSON.stringify(profile) +
      '\nUser typed: "cof tmrw?"\nReturn exactly 3 suggestions as JSON.',
  },
];

async function run(c, stream) {
  const body = {
    model: MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: c.user },
    ],
    temperature: 0.4,
    max_tokens: 200,
    reasoning_effort: "none",
    response_format: { type: "json_object" },
    stream,
  };

  const t0 = performance.now();
  const res = await fetch("https://api.fireworks.ai/inference/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    console.error(c.mode, stream ? "stream" : "plain", "HTTP", res.status, await res.text());
    return;
  }

  let firstTokenMs = null;
  let text = "";
  if (stream) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6);
        if (data === "[DONE]") continue;
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta?.content;
          if (delta) {
            if (firstTokenMs === null) firstTokenMs = performance.now() - t0;
            text += delta;
          }
        } catch {}
      }
    }
  } else {
    const json = await res.json();
    text = json.choices?.[0]?.message?.content ?? "";
  }
  const totalMs = performance.now() - t0;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  console.log(
    `[${c.mode}/${stream ? "stream" : "plain"}] total=${totalMs.toFixed(0)}ms` +
      (firstTokenMs !== null ? ` ttft=${firstTokenMs.toFixed(0)}ms` : "")
  );
  console.log("  ", JSON.stringify(parsed));
}

for (const c of cases) {
  await run(c, false);
  await run(c, true);
}
