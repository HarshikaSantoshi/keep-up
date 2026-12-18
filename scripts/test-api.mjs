// End-to-end test of the local Keep Up API.
// Usage: node scripts/test-api.mjs [baseUrl]   (default http://localhost:3000)
// 1. Streaming reply mode: prints when each suggestion arrives (time to first).
// 2. Non-streaming reply mode: the fallback path.
// 3. Flags replies that might contain invented personal facts (times, places, plans).
// 4. Expand mode sanity check.

const BASE = process.argv[2] || "http://localhost:3000";
const TURN = "Do you wanna grab dinner tonight?";
const PROFILE = {
  name: "Sam",
  style: "short and casual",
  people: ["Mum"],
  facts: ["vegetarian"]
};

const SUSPICIOUS =
  /\b\d|o'?clock|\bam\b|\bpm\b|\bmorning\b|\bafternoon\b|\bevening\b|tonight at|at the|let's go to|restaurant|café|cafe/i;

function flag(list) {
  return list.map((s) => (SUSPICIOUS.test(s) ? " <-- check: possible invented fact" : ""));
}

async function testStreamingReply() {
  console.log("=== 1. Streaming reply mode ===");
  const t0 = performance.now();
  const res = await fetch(BASE + "/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "reply", stream: true, turns: [{ role: "other", text: TURN }], profile: PROFILE })
  });
  console.log("HTTP", res.status, "content-type:", res.headers.get("content-type"));
  if (!res.ok) {
    console.log(await res.text());
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let content = "";
  let serverMs = 0;
  let seen = 0;
  const completeStrings = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let ev;
      try { ev = JSON.parse(payload); } catch { continue; }
      if (ev.keepup_done) { serverMs = ev.ms; continue; }
      const delta = ev.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        content += delta;
        // count complete quoted strings the way the browser client does
        const matches = content.match(/"suggestions"\s*:\s*\[([\s\S]*)/);
        if (matches) {
          const arr = matches[1];
          const strings = arr.match(/"(?:[^"\\]|\\.)*"/g) || [];
          const closed = /"(?:[^"\\]|\\.)*"\s*(?:,|\])/.test(arr.slice(-200));
          const n = strings.length - (closed ? 0 : 1);
          if (n > seen) {
            seen = n;
            console.log(`  suggestion #${n} complete at ${Math.round(performance.now() - t0)} ms`);
          }
        }
      }
    }
  }
  const final = JSON.parse(content);
  console.log(`  stream done: ${Math.round(performance.now() - t0)} ms client, ${serverMs} ms server`);
  final.suggestions.forEach((s, i) => console.log(`  ${i + 1}. ${s}${flag(final.suggestions)[i]}`));
}

async function testPlainReply() {
  console.log("=== 2. Non-streaming reply mode (fallback path) ===");
  const t0 = performance.now();
  const res = await fetch(BASE + "/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "reply", turns: [{ role: "other", text: TURN }], profile: PROFILE })
  });
  const data = await res.json();
  console.log(`  HTTP ${res.status}, ${Math.round(performance.now() - t0)} ms client, ${data.ms} ms server`);
  (data.suggestions || []).forEach((s, i) => console.log(`  ${i + 1}. ${s}${(data.suggestions || []).length ? flag(data.suggestions)[i] : ""}`));
  if (data.error) console.log("  error:", data.error);
}

async function testExpand() {
  console.log("=== 3. Expand mode ===");
  const res = await fetch(BASE + "/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "expand", turns: [{ role: "other", text: TURN }], typed: "veg opt ok?", profile: PROFILE })
  });
  const data = await res.json();
  console.log(`  HTTP ${res.status}, ${data.ms} ms server`);
  (data.suggestions || [data.error]).forEach((s, i) => console.log(`  ${i + 1}. ${s}`));
}

await testStreamingReply();
await testPlainReply();
await testExpand();
