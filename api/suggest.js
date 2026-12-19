const DEFAULT_MODEL =
  "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast";
const API_URL = "https://api.fireworks.ai/inference/v1/chat/completions";

const MAX_BODY_BYTES = 16384;
const MAX_TURNS = 8;
const MAX_TURN_CHARS = 400;
const MAX_TYPED_CHARS = 200;
const RATE_LIMIT_MAX = 90;
const RATE_LIMIT_WINDOW_MS = 60_000;

const rateBuckets = new Map();

function clamp(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function cleanList(value, maxItems, maxChars) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => clamp(item, maxChars))
    .filter(Boolean)
    .slice(0, maxItems);
}

function cleanProfile(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  return {
    name: clamp(p.name, 80),
    style: clamp(p.style, 120),
    people: cleanList(p.people, 8, 60),
    facts: cleanList(p.facts, 12, 120),
  };
}

function cleanTurns(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t) => t && typeof t === "object" && typeof t.text === "string")
    .map((t) => ({
      role: t.role === "you" ? "you" : "other",
      text: clamp(t.text, MAX_TURN_CHARS),
    }))
    .filter((t) => t.text)
    .slice(-MAX_TURNS);
}

function formatTurns(turns) {
  if (!turns.length) return "(no conversation yet)";
  return turns
    .map((t) => `${t.role === "you" ? "You" : "Them"}: ${t.text}`)
    .join("\n");
}

function formatProfile(profile) {
  const lines = [];
  if (profile.name) lines.push(`Name: ${profile.name}`);
  if (profile.style) lines.push(`Preferred speaking style: ${profile.style}`);
  if (profile.people.length)
    lines.push(`People they talk to: ${profile.people.join(", ")}`);
  if (profile.facts.length)
    lines.push(`Facts they are happy to have used: ${profile.facts.join(", ")}`);
  return lines.length ? lines.join("\n") : "(no profile provided)";
}

const SYSTEM_PROMPT = [
  "You are Keep Up, a conversation helper for someone who cannot speak but can type or tap.",
  "Write replies as the user, in first person, short enough to say aloud (usually under 15 words).",
  "Use only the profile's style and facts; never invent personal facts, medical details, names or commitments.",
  "Match the user's preferred speaking style when one is given.",
  "Return ONLY JSON in the form {\"suggestions\":[\"...\"]} with no other text.",
].join(" ");

function buildMessages({ mode, turns, typed, profile }) {
  const context = [
    `Conversation so far (oldest first):\n${formatTurns(turns)}`,
    `User profile:\n${formatProfile(profile)}`,
  ];

  if (mode === "reply") {
    const user = [
      ...context,
      [
        "Task: reply mode.",
        "The other person just spoke. Write 4 short replies the user could say next, as the user.",
        "Make them deliberately varied: (1) agree or yes, (2) decline or no, (3) a short detail, (4) a question back.",
        "All four must fit the last thing said and the conversation. Do not repeat the same idea.",
        "Never invent specific personal facts the user has not given: no times, dates, places, names, prices or plans.",
        'For the detail reply, use only facts from the user\'s profile, or stay general (for example "Let me check my plans").',
        'Return exactly 4 strings in JSON: {"suggestions":["...","...","...","..."]}.',
      ].join("\n"),
    ].join("\n\n");
    return [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: user },
    ];
  }

  const user = [
    ...context,
    [
      "Task: expand mode.",
      `The user typed: "${typed}"`,
      "Expand it into 3 full sentences the user could say aloud, keeping their meaning and their words.",
      "Order them from most literal to slightly fuller. Stay in the context of the conversation.",
      "Do not add new information, facts, names, times or commitments that are not implied by what they typed.",
      'Return exactly 3 strings in JSON: {"suggestions":["...","...","..."]}.',
    ].join("\n"),
  ].join("\n\n");
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: user },
  ];
}

function parseSuggestions(content, count) {
  let text = String(content == null ? "" : content).trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");

  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        data = JSON.parse(text.slice(start, end + 1));
      } catch {
        data = null;
      }
    }
  }

  const raw = Array.isArray(data)
    ? data
    : data && Array.isArray(data.suggestions)
      ? data.suggestions
      : [];

  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = item
      .trim()
      .replace(/^\s*\d+[.)]\s*/, "")
      .replace(/\s+/g, " ")
      .slice(0, 200);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= count) break;
  }
  return out;
}

function checkRateLimit(ip) {
  const now = Date.now();
  if (rateBuckets.size > 5000) rateBuckets.clear();
  const stamps = (rateBuckets.get(ip) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (stamps.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(ip, stamps);
    return false;
  }
  stamps.push(now);
  rateBuckets.set(ip, stamps);
  return true;
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Use POST." });
  }

  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return send(res, 413, { error: "Request is too large." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return send(res, 400, { error: "Invalid JSON." });
    }
  }
  if (!body || typeof body !== "object") {
    return send(res, 400, { error: "Invalid request body." });
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
    return send(res, 413, { error: "Request is too large." });
  }

  const ip =
    String(req.headers["x-forwarded-for"] || "")
      .split(",")[0]
      .trim() ||
    (req.socket && req.socket.remoteAddress) ||
    "unknown";
  if (!checkRateLimit(ip)) {
    res.setHeader("Retry-After", "30");
    return send(res, 429, {
      error: "Too many requests. Wait a moment and try again.",
    });
  }

  if (body.mode === "warmup") {
    // Wakes this function instance and warms the keep-alive connection to
    // the model before a real suggestion is needed. Fire-and-forget from
    // the client; the reply content is irrelevant.
    const t = Date.now();
    const warmKey = process.env.FIREWORKS_API_KEY;
    if (warmKey) {
      try {
        await fetch(API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${warmKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: process.env.FIREWORKS_MODEL || DEFAULT_MODEL,
            messages: [{ role: "user", content: "Reply with the single word: OK" }],
            temperature: 0,
            max_tokens: 8,
            reasoning_effort: "none",
            stream: false,
          }),
          signal: AbortSignal.timeout(6000),
        });
      } catch {
        // warming is best-effort
      }
    }
    return send(res, 200, {
      ok: true,
      ms: Date.now() - t,
      region: process.env.VERCEL_REGION || "local"
    });
  }

  const mode = body.mode === "expand" ? "expand" : body.mode === "reply" ? "reply" : null;
  if (!mode) {
    return send(res, 400, { error: 'mode must be "reply" or "expand".' });
  }

  const turns = cleanTurns(body.turns);
  const profile = cleanProfile(body.profile);
  const typed = clamp(body.typed, MAX_TYPED_CHARS);

  if (mode === "expand" && !typed) {
    return send(res, 400, { error: "Type something to expand." });
  }
  if (mode === "reply" && !turns.length) {
    return send(res, 400, { error: "No conversation to reply to yet." });
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    return send(res, 500, { error: "Server is missing FIREWORKS_API_KEY." });
  }

  let model = process.env.FIREWORKS_MODEL || DEFAULT_MODEL;
  if (body.variant === "compare") {
    model = process.env.FIREWORKS_COMPARE_MODEL;
    if (!model) {
      return send(res, 400, { error: "Comparison model is not configured." });
    }
  }

  const count = mode === "reply" ? 4 : 3;

  // Streaming path (reply mode only): relay the model's SSE stream so the
  // browser can show suggestions one by one. Falls back to the plain JSON
  // path below on any failure (the client retries without stream:true).
  const wantsStream =
    body.stream === true && mode === "reply" && process.env.FIREWORKS_STREAM !== "off";

  if (wantsStream) {
    const streamStarted = Date.now();
    let upstream;
    try {
      upstream = await fetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: buildMessages({ mode, turns, typed, profile }),
          temperature: 0.4,
          max_tokens: 200,
          reasoning_effort: "none",
          response_format: { type: "json_object" },
          stream: true,
        }),
        signal: AbortSignal.timeout(12000),
      });
    } catch (err) {
      const timedOut = err && (err.name === "TimeoutError" || err.name === "AbortError");
      return send(res, timedOut ? 504 : 502, {
        error: timedOut
          ? "The model took too long. Try again."
          : "Could not reach the model. Check your connection.",
      });
    }

    if (!upstream.ok) {
      return send(res, 502, { error: "The model request failed. Try again." });
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Accel-Buffering", "no");

    try {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.write(
        "data: " +
          JSON.stringify({
            keepup_done: true,
            ms: Date.now() - streamStarted,
            region: process.env.VERCEL_REGION || "local"
          }) +
          "\n\n"
      );
    } catch {
      // client disconnected or the stream broke; fall through to end()
    }
    try { res.end(); } catch {}
    return;
  }

  const started = Date.now();

  let upstream;
  try {
    upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: buildMessages({ mode, turns, typed, profile }),
        temperature: 0.4,
        max_tokens: 200,
        reasoning_effort: "none",
        response_format: { type: "json_object" },
        stream: false,
      }),
      signal: AbortSignal.timeout(9000),
    });
  } catch (err) {
    const timedOut = err && (err.name === "TimeoutError" || err.name === "AbortError");
    return send(res, timedOut ? 504 : 502, {
      error: timedOut
        ? "The model took too long. Try again."
        : "Could not reach the model. Check your connection.",
    });
  }

  if (!upstream.ok) {
    return send(res, 502, { error: "The model request failed. Try again." });
  }

  let data;
  try {
    data = await upstream.json();
  } catch {
    return send(res, 502, { error: "The model returned an unreadable response." });
  }

  const content =
    data &&
    data.choices &&
    data.choices[0] &&
    data.choices[0].message &&
    data.choices[0].message.content;

  const suggestions = parseSuggestions(content, count);
  if (!suggestions.length) {
    return send(res, 502, { error: "The model returned no suggestions." });
  }

  return send(res, 200, {
    suggestions,
    ms: Date.now() - started,
    mode,
    region: process.env.VERCEL_REGION || "local"
  });
};
