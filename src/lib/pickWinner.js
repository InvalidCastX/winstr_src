// Winstr canonical winner selection, algorithm "winstr-v2". One equal entry per participant.
export const ALGORITHM_VERSION = "winstr-v2";
export const INSTANT_ALGORITHM_VERSION = "winstr-instant-v1";
const HEX64 = /^[0-9a-f]{64}$/;
const SEED_HEX64 = /^[0-9a-f]{64}$/i;
const RANDOM_RANGE = 1n << 256n;

// Step 1: normalize + validate the Bitcoin block hash (lowercase, exactly 64 hex chars).
export function normalizeBlockHash(h) {
  const x = String(h || "").trim().toLowerCase();
  if (!HEX64.test(x)) throw new Error("Block hash must be exactly 64 hexadecimal characters.");
  return x;
}

// Steps 2-5: sort by lowercase hex pubkey, include one npub per participant, join with "\n",
// canonical string = blockHash + "\n" + participantNpubs.
export function buildCanonicalInput(blockHash, participants) {
  const hash = normalizeBlockHash(blockHash);
  const sorted = participants.filter((p) => p.points > 0)
    .sort((a, b) => (a.pubkey.toLowerCase() < b.pubkey.toLowerCase() ? -1 : 1));
  const entries = sorted.map((p) => p.npub);
  if (!entries.length) throw new Error("No qualified entries to draw from.");
  return { hash, entries, canonical: hash + "\n" + entries.join("\n") };
}

export async function pickWinner(blockHash, participants) {
  const { hash, entries, canonical } = buildCanonicalInput(blockHash, participants);
  // Step 6-7: UTF-8 encode, SHA-256 via Web Crypto.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
  // Step 8: big-endian unsigned integer. BigInt, never Number (256 bits).
  let n = 0n;
  for (const b of digest) n = (n << 8n) | BigInt(b);
  // Step 9-10: modulo total entries, index into flat array.
  const winnerIndex = Number(n % BigInt(entries.length));
  const winnerNpub = entries[winnerIndex];
  return {
    algorithm: ALGORITHM_VERSION, blockHash: hash, canonical,
    digestHex: [...digest].map((b) => b.toString(16).padStart(2, "0")).join(""),
    totalEntries: entries.length, winnerIndex, winnerNpub,
    winnerPubkey: participants.find((p) => p.npub === winnerNpub).pubkey,
  };
}

export function pickInstantWinner(participants, seed) {
  const sorted = participants.filter((p) => p.points > 0)
    .sort((a, b) => (a.pubkey.toLowerCase() < b.pubkey.toLowerCase() ? -1 : 1));
  const entries = sorted.map((p) => p.npub);
  if (!entries.length) throw new Error("No qualified entries to draw from.");

  const entryCount = BigInt(entries.length);
  const limit = RANDOM_RANGE - RANDOM_RANGE % entryCount;
  let randomSeed;
  let value;

  if (seed === undefined) {
    const bytes = new Uint8Array(32);
    do {
      crypto.getRandomValues(bytes);
      value = bytes.reduce((n, byte) => (n << 8n) | BigInt(byte), 0n);
    } while (value >= limit);
    randomSeed = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } else {
    randomSeed = String(seed).toLowerCase();
    if (!SEED_HEX64.test(randomSeed)) throw new Error("Instant draw seed must be exactly 64 hexadecimal characters.");
    value = BigInt(`0x${randomSeed}`);
    if (value >= limit) throw new Error("Instant draw seed is outside the unbiased selection range.");
  }

  const winnerIndex = Number(value % entryCount);
  const winnerNpub = entries[winnerIndex];
  return {
    algorithm: INSTANT_ALGORITHM_VERSION,
    canonical: randomSeed + "\n" + entries.join("\n"),
    randomSeed,
    totalEntries: entries.length,
    winnerIndex,
    winnerNpub,
    winnerPubkey: sorted.find((p) => p.npub === winnerNpub).pubkey,
  };
}
