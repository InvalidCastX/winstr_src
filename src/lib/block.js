const API = "https://mempool.space/api";
const BCH_API = "https://api.blockchair.com/bitcoin-cash/blocks?limit=1";
const j = async (u) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Block provider returned HTTP ${r.status}.`);
  return r.text();
};
export async function latestBlock() {
  const [height, hash] = await Promise.all([j(API + "/blocks/tip/height"), j(API + "/blocks/tip/hash")]);
  return { height: Number(height), hash: hash.trim().toLowerCase(), retrievedAt: new Date().toISOString(), source: "mempool.space (latest)" };
}
export async function latestBchBlock() {
  const response = await fetch(BCH_API);
  if (!response.ok) throw new Error(`BCH block provider returned HTTP ${response.status}.`);
  const data = await response.json();
  const block = data?.data?.[0];
  if (!Number.isSafeInteger(block?.id) || !/^[0-9a-f]{64}$/i.test(block.hash || "")) {
    throw new Error("BCH block provider returned invalid latest-block data.");
  }
  return {
    height: block.id,
    hash: block.hash.toLowerCase(),
    retrievedAt: new Date().toISOString(),
    source: "Blockchair (BCH latest)",
  };
}
