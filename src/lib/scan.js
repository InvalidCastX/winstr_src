import { SimplePool, verifyEvent, nip19 } from "nostr-tools";
import { bolt11Msats } from "./points.js";

export const DEFAULT_RELAYS = ["wss://relay.bchnostr.com","wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net", "wss://relay.nostr.band"];
const TIMEOUT = 15000;
const EVENT_LIMIT = 2000;
const PROFILE_TIMEOUT = 2500;
const PROFILE_BATCH_SIZE = 3;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);
const tagVal = (e, n) => e.tags.find((t) => t[0] === n)?.[1];

export async function fetchPost(id, relays) {
  const pool = new SimplePool();
  try { return (await withTimeout(pool.querySync(relays, { ids: [id] }, { maxWait: 6000 }), 7000))[0] || null; }
  catch { return null; } finally { pool.close(relays); }
}

// NIP-10 (marked + positional) and NIP-22 (kind 1111) reply detection, relative to the target id.
function isReply(e, id) {
  const es = e.tags.filter((t) => t[0] === "e");
  if (e.kind === 1111) return es.some((t) => t[1] === id);
  const reply = es.find((t) => t[3] === "reply");
  if (reply) return reply[1] === id;
  const root = es.find((t) => t[3] === "root");
  if (root) return root[1] === id;
  return es.length > 0 && es[es.length - 1][1] === id;
}

export async function scanPost({ id, relays, preferredRelay, onProgress, onRelay, onPost = () => {} }) {
  const pool = new SimplePool();
  const status = Object.fromEntries(relays.map((r) => [r, "connecting"]));
  const events = new Map();
  const limitedRelays = [];
  onRelay({ ...status }); onProgress("Connecting to relays...");
  Promise.resolve()
    .then(() => withTimeout(pool.querySync(relays, { ids: [id], limit: 1 }, { maxWait: 6000 }), 7000))
    .then((posts) => posts.find((post) => post.id === id && verifyEvent(post)) || null)
    .catch(() => null)
    .then(onPost);
  await Promise.all(relays.map(async (r) => {
    try {
      status[r] = "connected"; onRelay({ ...status });
      const evs = await withTimeout(pool.querySync([r], { kinds: [1, 6, 7, 16, 1111, 9735], "#e": [id], limit: EVENT_LIMIT }, { maxWait: TIMEOUT }), TIMEOUT + 500);
      if (evs.length >= EVENT_LIMIT) limitedRelays.push(r);
      evs.forEach((e) => events.set(e.id, e)); // global dedupe by event id
      status[r] = "completed";
    } catch (e) { status[r] = e.message === "timeout" ? "timed out" : "failed"; }
    onRelay({ ...status }); onProgress(`Scanning interactions... ${events.size} events found`);
  }));
  if (Object.values(status).every((s) => s !== "completed")) { pool.close(relays); throw new Error("All relays failed."); }

  const P = {}; let rejected = 0;
  const get = (pk) => (P[pk] ??= { pubkey: pk, npub: nip19.npubEncode(pk), name: "", picture: "", liked: false, reposted: false, replied: false, zapped_sats: 0, points: 0, profileCreated: null, proof: { likes: [], reposts: [], replies: [], zaps: [] } });
  onProgress("Validating events...");
  for (const e of events.values()) {
    if (!verifyEvent(e)) { rejected++; continue; } // never trust relay data
    const es = e.tags.filter((t) => t[0] === "e");
    if (e.kind === 7) {
      if (es.at(-1)?.[1] !== id || e.content === "-") { rejected++; continue; } // NIP-25: last e tag is target
      const p = get(e.pubkey); p.liked = true; p.proof.likes.push(e.id);
    } else if (e.kind === 6 || e.kind === 16) {
      if (!es.some((t) => t[1] === id)) { rejected++; continue; }
      const p = get(e.pubkey); p.reposted = true; p.proof.reposts.push(e.id);
    } else if (e.kind === 1 || e.kind === 1111) {
      if (!isReply(e, id)) { rejected++; continue; }
      const p = get(e.pubkey); p.replied = true; p.proof.replies.push(e.id);
    } else if (e.kind === 9735) {
      let req; try { req = JSON.parse(tagVal(e, "description")); } catch { rejected++; continue; }
      const msats = bolt11Msats(tagVal(e, "bolt11"));
      if (!req || req.kind !== 9734 || !verifyEvent(req) || !msats || !es.some((t) => t[1] === id) || !req.tags.some((t) => t[0] === "e" && t[1] === id)) { rejected++; continue; }
      const p = get(req.pubkey); p.zapped_sats += Math.floor(msats / 1000); p.proof.zaps.push(e.id);
    }
  }
  const list = Object.values(P);
  const live = relays.filter((r) => status[r] === "completed");
  const primaryRelay = live.includes(preferredRelay) ? preferredRelay : live[0];
  const backupRelays = live.filter((r) => r !== primaryRelay);
  const queryProfiles = async (profileRelays, authors) => {
    if (!profileRelays.length) return [];
    try {
      return await withTimeout(
        pool.querySync(profileRelays, { kinds: [0], authors }, { maxWait: PROFILE_TIMEOUT }),
        PROFILE_TIMEOUT + 500,
      );
    } catch {
      return [];
    }
  };
  const chunks = [];
  for (let i = 0; i < list.length; i += 100) chunks.push(list.slice(i, i + 100));
  onProgress("Loading participant profiles from preferred relay and backups...");
  for (let i = 0; i < chunks.length; i += PROFILE_BATCH_SIZE) {
    await Promise.all(chunks.slice(i, i + PROFILE_BATCH_SIZE).map(async (chunk) => {
      const authors = chunk.map((p) => p.pubkey);
      const [primaryProfiles, backupProfiles] = await Promise.all([
        queryProfiles(primaryRelay ? [primaryRelay] : [], authors),
        queryProfiles(backupRelays, authors),
      ]);
      const newest = {};
      for (const ev of [...primaryProfiles, ...backupProfiles]) {
        if (!newest[ev.pubkey] || ev.created_at > newest[ev.pubkey].created_at) newest[ev.pubkey] = ev;
      }
      for (const p of chunk) {
        const ev = newest[p.pubkey]; if (!ev) continue;
        try { const m = JSON.parse(ev.content); p.name = m.display_name || m.name || ""; p.picture = /^https?:\/\//.test(m.picture || "") ? m.picture : ""; p.profileCreated = ev.created_at; } catch {}
      }
    }));
  }
  pool.close(relays);
  onProgress("Preparing giveaway wheel...");
  return {
    participants: list,
    relayStatus: status,
    complete: Object.values(status).every((s) => s === "completed") && !limitedRelays.length,
    limitReached: limitedRelays.length > 0,
    limitedRelays,
    eventLimit: EVENT_LIMIT,
    rejected,
    eventCount: events.size,
  };
}
