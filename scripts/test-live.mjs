// Measure the live site's reply latency (streaming first-suggestion time).
// Usage: node scripts/test-live.mjs [baseUrl] [runs]
// Fires one throwaway request first to wake the function, then measures N runs.

const BASE = process.argv[2] || "https://keep-up-with-me.vercel.app";
const RUNS = Number(process.argv[3] || 5);
const TURN = "Do you wanna grab dinner tonight?";
const PROFILE = { name: "Sam", style: "short and casual", people: ["Mum"], facts: ["vegetarian"] };

function countCompleteSuggestions(content) {
  const m = content.match(/"suggestions"\s*:\s*\[([\s\S]*)/);
  if (!m) return 0;
  const arr = m[1];
  const strings = arr.match(/"(?:[^"\\]|\\.)*"/g) || [];
  const closed = /"(?:[^"\\]|\\.)*"\s*(?:,|\])/.test(arr.slice(-200));
  return strings.length - (closed ? 0 : 1);
}

async function measureOnce(label) {
  const t0 = performance.now();
  const res = await fetch(BASE + "/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "reply", stream: true, turns: [{ role: "other", text: TURN }], profile: PROFILE })
  });
  if (!res.ok) {
    console.log(label, "HTTP", res.status, await res.text());
    return null;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let content = "";
  let serverMs = 0;
  let region = "";
  let seen = 0;
  let firstMs = null;
  let ttfb = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (ttfb === null) ttfb = performance.now() - t0;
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
      if (ev.keepup_done) { serverMs = ev.ms; region = ev.region || ""; continue; }
      const delta = ev.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        content += delta;
        const n = countCompleteSuggestions(content);
        if (n > seen) {
          seen = n;
          if (firstMs === null) firstMs = performance.now() - t0;
        }
      }
    }
  }
  const total = performance.now() - t0;
  const result = { ttfb: Math.round(ttfb || 0), first: Math.round(firstMs || 0), total: Math.round(total), serverMs: serverMs, region };
  console.log(label, JSON.stringify(result));
  return result;
}

// one throwaway to warm whatever is cold, then measure
await measureOnce("warmup:");
const results = [];
for (let i = 1; i <= RUNS; i++) results.push(await measureOnce("run " + i + ":"));
const firsts = results.filter(Boolean).map(r => r.first).sort((a, b) => a - b);
const med = firsts[Math.floor(firsts.length / 2)];
console.log("median first-suggestion:", med + " ms over " + firsts.length + " runs");
