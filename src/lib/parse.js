import { nip19 } from "nostr-tools";
// Accepts note1, nevent1, 64-hex ids, and primal.net / njump.me URLs. Returns {id, relays} or null.
export function parseNoteInput(raw) {
  let s = String(raw || "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    try { const parts = new URL(s).pathname.split("/").filter(Boolean); s = parts[parts.length - 1] || ""; } catch { return null; }
  }
  s = s.replace(/^nostr:/i, "");
  if (/^[0-9a-f]{64}$/i.test(s)) return { id: s.toLowerCase(), relays: [] };
  try {
    const d = nip19.decode(s);
    if (d.type === "note") return { id: d.data, relays: [] };
    if (d.type === "nevent") return { id: d.data.id, relays: d.data.relays || [] };
  } catch {}
  return null;
}
