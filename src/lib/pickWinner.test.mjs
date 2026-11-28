import { ALGORITHM_VERSION, INSTANT_ALGORITHM_VERSION, pickInstantWinner, pickWinner } from "./pickWinner.js";
import assert from "node:assert";
const ps = [
  { pubkey: "bb", npub: "npubB", points: 1 },
  { pubkey: "aa", npub: "npubA", points: 20 },
  { pubkey: "cc", npub: "npubC", points: 0 },
];
const h = "00000000000000000000".padEnd(64, "a");
const r1 = await pickWinner(h, ps), r2 = await pickWinner(h.toUpperCase(), [...ps].reverse());
assert.equal(ALGORITHM_VERSION, "winstr-v2");
assert.equal(r1.canonical, h + "\nnpubA\nnpubB");
assert.deepEqual(r1, r2);
assert.equal(r1.totalEntries, 2);
const instant = pickInstantWinner(ps, "0".repeat(64));
assert.equal(INSTANT_ALGORITHM_VERSION, "winstr-instant-v1");
assert.equal(instant.algorithm, INSTANT_ALGORITHM_VERSION);
assert.equal(instant.randomSeed, "0".repeat(64));
assert.equal(instant.canonical, "0".repeat(64) + "\nnpubA\nnpubB");
assert.equal(instant.winnerNpub, "npubA");
assert.equal(instant.winnerIndex, 0);
const threeEntrants = [...ps.slice(0, 2), { ...ps[2], points: 1 }];
assert.throws(() => pickInstantWinner(threeEntrants, "f".repeat(64)), /unbiased selection range/);
const generatedInstant = pickInstantWinner(ps);
assert.match(generatedInstant.randomSeed, /^[0-9a-f]{64}$/);
assert.ok(generatedInstant.winnerIndex >= 0 && generatedInstant.winnerIndex < generatedInstant.totalEntries);
console.log("ok", r1.winnerNpub, r1.winnerIndex, instant.winnerNpub, instant.winnerIndex);
