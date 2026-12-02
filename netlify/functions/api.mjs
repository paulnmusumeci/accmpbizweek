import { getStore } from "@netlify/blobs";
export const config = { path: "/api" };
const CH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 5 }, () => CH[Math.floor(Math.random() * CH.length)]).join("");
const out = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clean = (x) => String(x || "").replace(/[^\w-]/g, "").slice(0, 40);
const HOST = ["hostState", "setBiz", "setOpen", "saveResults", "newCode", "resetVotes", "testVotes", "changePass"];

async function getCfg(s) {
  let c = await s.get("config", { type: "json" });
  if (!c) {
    c = { biz: Array.from({ length: 13 }, (_, i) => ({ id: "b" + (i + 1), n: "Business " + (i + 1) })), code: newCode(), open: false, pw: "accmp", saved: 0, savedWhy: "" };
    await s.setJSON("config", c);
  }
  return c;
}
async function voteKeys(s) { return (await s.list({ prefix: "votes/" })).blobs.map((b) => b.key); }
async function tally(s, c) {
  const keys = await voteKeys(s), valid = new Set(c.biz.filter((b) => b.n.trim()).map((b) => b.id));
  const votes = {}; let total = 0, voted = 0;
  valid.forEach((id) => (votes[id] = 0));
  for (const k of keys) { const [, bz, cd, dev] = k.split("/"); if (!valid.has(bz)) continue; votes[bz]++; total++; if (cd === c.code && !dev.startsWith("test-")) voted++; }
  return { votes, total, voted };
}
async function state(s, c) {
  const t = await tally(s, c), last = (await s.get("last", { type: "json" })) || 0;
  return { ok: true, biz: c.biz, code: c.code, open: c.open, last, now: Date.now(), votes: t.votes, total: t.total, joined: t.voted, voted: t.voted, saved: c.saved, savedWhy: c.savedWhy };
}
async function snapshot(s, c, why) {
  const t = await tally(s, c);
  await s.setJSON("results/" + Date.now(), { why, at: new Date().toISOString(), biz: c.biz, votes: t.votes, total: t.total });
  c.saved = Date.now(); c.savedWhy = why; await s.setJSON("config", c);
}
async function addVote(s, id, code, dev) { await s.set(`votes/${id}/${code}/${dev}`, "1"); await s.setJSON("last", Date.now()); }

export default async (req) => {
  if (req.method !== "POST") return out({ ok: false, msg: "POST only" });
  let b; try { b = await req.json(); } catch { return out({ ok: false, msg: "Bad request" }); }
  const fn = b.fn, a = b.args || [];
  try {
    const s = getStore({ name: "bw", consistency: "strong" }), c = await getCfg(s);
    if (HOST.includes(fn) && a[0] !== c.pw) return out({ ok: false, msg: "That passphrase isn’t right." });
    const shown = () => c.biz.filter((x) => x.n.trim());
    if (fn === "join") {
      if (!c.open) return out({ ok: false, msg: "Voting isn’t open yet." });
      if (String(a[0]).trim().toUpperCase() !== c.code) return out({ ok: false, msg: "That code isn’t right." });
      return out({ ok: true, biz: shown() });
    }
    if (fn === "vote") {
      if (!c.open) return out({ ok: false, msg: "Voting has closed." });
      if (String(a[0]).trim().toUpperCase() !== c.code) return out({ ok: false, msg: "That code has expired." });
      const biz = shown().find((x) => x.id === a[1]);
      if (!biz) return out({ ok: false, msg: "That business isn’t available any more." });
      await addVote(s, biz.id, c.code, clean(a[2]) || "x" + Date.now());
      return out({ ok: true });
    }
    if (fn === "hostState") return out(await state(s, c));
    if (fn === "setBiz") {
      c.biz = (a[1] || []).slice(0, 120).map((x) => ({ id: clean(x.id).slice(0, 20), n: String(x.n || "").slice(0, 40) }));
      await s.setJSON("config", c); return out(await state(s, c));
    }
    if (fn === "setOpen") {
      if (c.open && !a[1]) await snapshot(s, c, "Voting closed");
      c.open = !!a[1]; await s.setJSON("config", c); return out(await state(s, c));
    }
    if (fn === "saveResults") { await snapshot(s, c, "Saved by host"); return out(await state(s, c)); }
    if (fn === "newCode") { c.code = newCode(); await s.setJSON("config", c); return out(await state(s, c)); }
    if (fn === "resetVotes") {
      await snapshot(s, c, "Before reset");
      const keys = await voteKeys(s);
      for (let i = 0; i < keys.length; i += 25) await Promise.all(keys.slice(i, i + 25).map((k) => s.delete(k)));
      await s.setJSON("last", 0); return out(await state(s, c));
    }
    if (fn === "testVotes") {
      const z = shown();
      await Promise.all(Array.from({ length: z.length ? 10 : 0 }, (_, i) => addVote(s, z[Math.floor(Math.random() * z.length)].id, c.code, "test-" + Date.now() + i)));
      return out(await state(s, c));
    }
    if (fn === "changePass") {
      const np = String(a[1] || "");
      if (np.length < 6 || np.length > 64) return out({ ok: false, msg: "Use 6 to 64 characters." });
      c.pw = np; await s.setJSON("config", c); return out(await state(s, c));
    }
    return out({ ok: false, msg: "Unknown request" });
  } catch (e) { return out({ ok: false, net: true, msg: "Connection problem — please try again." }); }
};
