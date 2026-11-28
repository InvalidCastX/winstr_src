export const zapPoints = (sats) => Math.min(10, Math.floor(sats / 21));
export function computePoints(p) {
  const like = p.liked ? 1 : 0, reply = p.replied ? 2 : 0, repost = p.reposted ? 3 : 0, zap = zapPoints(p.zapped_sats);
  return { like, reply, repost, zap, total: like + reply + repost + zap };
}
export function qualifies(p, f) {
  if (f.liked && !p.liked) return false;
  if (f.reposted && !p.reposted) return false;
  if (f.replied && !p.replied) return false;
  if (f.zap && p.zapped_sats < f.zapMin) return false;
  if (f.pic && !p.picture) return false;
  if (f.age) {
    if (!p.profileCreated) return false;
    if ((Date.now() / 1000 - p.profileCreated) / 86400 < f.ageDays) return false;
  }
  return p.points > 0;
}
// BOLT11 amount (msats) from the human-readable part. Returns 0 if amountless/invalid.
export function bolt11Msats(inv) {
  const s = String(inv || "").toLowerCase(), i = s.lastIndexOf("1");
  if (i < 0) return 0;
  const m = /^ln(?:bc|tb|bcrt)(\d+)([munp]?)$/.exec(s.slice(0, i));
  if (!m) return 0;
  const n = BigInt(m[1]);
  const msats = { "": n * 100000000000n, m: n * 100000000n, u: n * 100000n, n: n * 100n, p: n / 10n }[m[2]];
  return Number(msats);
}
