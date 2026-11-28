import { useEffect, useMemo, useRef, useState } from "react";
import Wheel, { colorFor } from "./components/Wheel.jsx";
import { parseNoteInput } from "./lib/parse.js";
import { DEFAULT_RELAYS, scanPost } from "./lib/scan.js";
import { computePoints, qualifies, zapPoints } from "./lib/points.js";
import { pickWinner, pickInstantWinner, ALGORITHM_VERSION } from "./lib/pickWinner.js";
import { latestBlock, latestBchBlock } from "./lib/block.js";
import { playWheelTick, playWinnerSound, unlockAudio } from "./lib/sounds.js";
import { QRCodeSVG } from "qrcode.react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowsRotate,
  faBolt,
  faClock,
  faCube,
  faFileCsv,
  faFileExport,
  faGem,
  faHeart,
  faMagnifyingGlass,
  faShuffle,
  faShieldHalved,
  faStar,
  faTrophy,
  faAward,
  faSliders,
  faXmark,
  faVolumeHigh,
  faVolumeXmark,
} from "@fortawesome/free-solid-svg-icons";

const short = (s) => s.slice(0, 10) + "…" + s.slice(-6);
const nameOf = (p) => p.name || short(p.npub);
const bchNostr = (id) => `https://www.bchnostr.com/note/${id}`, bchNostrProfile = (pubkey) => `https://www.bchnostr.com/profile/${pubkey}`, njump = (id) => `https://njump.me/${id}`;
const BCH_DONATION_ADDRESS = "qrqgwyfapxfu6evefdr5xrgja7rucd7uw5h9d97vpq";
const BCH_DONATION_URI = `bitcoincash:${BCH_DONATION_ADDRESS}`;
const download = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };
const DEF_FILTERS = { liked: true, reposted: false, replied: false, zap: false, zapMin: 21, pic: false, age: false, ageDays: 30 };
const SESSION_KEY = "winstr.session.v1";
const DRAW_MODES = ["instant", "bitcoin", "bch"];

function loadSession() {
  if (typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) || "null");
    if (!saved) return null;
    if (saved.version !== 1 || !saved.data || !Array.isArray(saved.data.participants)) {
      window.sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return saved;
  } catch (error) {
    console.warn("Could not restore the saved Winstr session:", error);
    return null;
  }
}

function Logo({ size = 36 }) {
  return <img src="./favicon.svg" width={size} height={size} alt="" aria-hidden="true" className="shrink-0" />;
}
const CONFETTI_ICONS = [faStar, faTrophy, faHeart, faBolt, faAward, faGem];
function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 48 }, () => ({
    icon: CONFETTI_ICONS[Math.floor(Math.random() * CONFETTI_ICONS.length)],
    left: Math.random() * 100,
    delay: Math.random() * 1.2,
    duration: 3 + Math.random() * 1.5,
    size: 14 + Math.random() * 14,
    drift: Math.random() * 140 - 70,
    spin: 360 + Math.random() * 720,
    color: `hsl(${Math.random() * 360} 88% 55%)`,
  })), []);
  return (
    <div className="confetti-layer" aria-hidden="true">
      {pieces.map((piece, index) => (
        <FontAwesomeIcon
          key={index}
          icon={piece.icon}
          className="confetti-piece"
          style={{
            left: `${piece.left}%`,
            color: piece.color,
            fontSize: `${piece.size}px`,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.duration}s`,
            "--confetti-drift": `${piece.drift}px`,
            "--confetti-spin": `${piece.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}

export default function App() {
  const [restored] = useState(loadSession);
  const recoveredSpin = Boolean(restored?.spinning && restored?.result?.winner);
  const [view, setView] = useState(restored?.data ? (restored.view || "results") : "home");
  const [input, setInput] = useState(""), [err, setErr] = useState("");
  const [relays, setRelays] = useState(Array.isArray(restored?.relays) ? restored.relays : DEFAULT_RELAYS), [preferredRelay, setPreferredRelay] = useState(restored?.preferredRelay || DEFAULT_RELAYS[0]), [newRelay, setNewRelay] = useState("");
  const [scanning, setScanning] = useState(false), [progress, setProgress] = useState(""), [relayStatus, setRelayStatus] = useState(restored?.relayStatus || {});
  const [postPreview, setPostPreview] = useState(null);
  const [data, setData] = useState(restored?.data || null), [filters, setFilters] = useState({ ...DEF_FILTERS, ...restored?.filters }), [showF, setShowF] = useState(Boolean(restored?.showF)), [showRequirements, setShowRequirements] = useState(Boolean(restored?.showRequirements));
  const [q, setQ] = useState(""), [sel, setSel] = useState(recoveredSpin ? restored.result.winner.pubkey : null), [order, setOrder] = useState(restored?.order || null);
  const [drawnWinners, setDrawnWinners] = useState(Array.isArray(restored?.drawnWinners) ? restored.drawnWinners : []), [pendingDisqualified, setPendingDisqualified] = useState(Boolean(restored?.pendingDisqualified));
  const [mode, setMode] = useState(DRAW_MODES.includes(restored?.mode) ? restored.mode : "instant"), [blockErr, setBlockErr] = useState("");
  const [result, setResult] = useState(restored?.result || null), [revealed, setRevealed] = useState(recoveredSpin || Boolean(restored?.revealed)), [winnerOverlayOpen, setWinnerOverlayOpen] = useState(recoveredSpin || Boolean(restored?.winnerOverlayOpen)), [spinning, setSpinning] = useState(false), [recheck, setRecheck] = useState(restored?.recheck ?? null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [donationOpen, setDonationOpen] = useState(false), [donationCopied, setDonationCopied] = useState(false), [donationCopyError, setDonationCopyError] = useState("");
  const wheel = useRef();
  const postPreviewRequest = useRef(0);

  useEffect(() => {
    try {
      if (!data) {
        window.sessionStorage.removeItem(SESSION_KEY);
        setStorageWarning("");
        return;
      }
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        version: 1, view, relays, preferredRelay, relayStatus, data, filters, showF,
        showRequirements, order, drawnWinners, pendingDisqualified, mode, result,
        revealed, winnerOverlayOpen, spinning, recheck,
      }));
      setStorageWarning("");
    } catch (error) {
      console.warn("Could not save the Winstr session for refresh:", error);
      setStorageWarning("This browser could not save the session for refresh. Export a JSON backup before leaving.");
    }
  }, [view, relays, preferredRelay, relayStatus, data, filters, showF, showRequirements, order, drawnWinners, pendingDisqualified, mode, result, revealed, winnerOverlayOpen, spinning, recheck]);

  const all = useMemo(() => (data ? data.participants.map((p) => ({ ...p, points: computePoints(p).total })) : []), [data]);
  const interactionCounts = useMemo(() => ({
    liked: all.filter((p) => p.liked).length,
    reposted: all.filter((p) => p.reposted).length,
    replied: all.filter((p) => p.replied).length,
    zapped: all.filter((p) => p.zapped_sats > 0).length,
  }), [all]);
  const qualified = useMemo(() => all.filter((p) => qualifies(p, filters)), [all, filters]);
  const drawnPubkeys = useMemo(() => new Set(drawnWinners.map((drawn) => drawn.winner.pubkey)), [drawnWinners]);
  const remaining = useMemo(() => qualified.filter((p) => !drawnPubkeys.has(p.pubkey)), [qualified, drawnPubkeys]);
  const totalEntries = remaining.length;
  const canDraw = remaining.length > (result?.winner ? 1 : 0);
  const slices = useMemo(() => {
    let list = [...remaining].sort((a, b) => (a.pubkey < b.pubkey ? -1 : 1));
    if (order) list.sort((a, b) => (order[a.pubkey] ?? 0) - (order[b.pubkey] ?? 0));
    return list.map((p) => ({ pubkey: p.pubkey, points: 1, label: nameOf(p) }));
  }, [remaining, order]);
  const listed = useMemo(() => all.filter((p) => !q || (nameOf(p) + p.npub).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.points - a.points).slice(0, 300), [all, q]);
  const qSet = useMemo(() => new Set(qualified.map((p) => p.pubkey)), [qualified]);
  const set = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setResult(null); setRevealed(false); setWinnerOverlayOpen(false); setDrawnWinners([]); setPendingDisqualified(false); };

  async function doScan() {
    if (scanning) return;
    const target = parseNoteInput(input);
    if (!target) { setErr("Invalid note ID. Please paste a valid Nostr post link or note ID."); return; }
    setScanning(true); setErr("");
    try {
      const scanRelays = [...new Set([preferredRelay, ...target.relays, ...relays].filter(Boolean))];
      const requestId = ++postPreviewRequest.current;
      setPostPreview({ status: "loading" });
      const onPost = (post) => {
        if (requestId !== postPreviewRequest.current) return;
        setPostPreview(post
          ? { status: "loaded", content: post.content }
          : { status: "unavailable" });
      };
      const r = await scanPost({ id: target.id, relays: scanRelays, preferredRelay, onProgress: setProgress, onRelay: setRelayStatus, onPost });
      setData({ ...r, id: target.id, scannedAt: new Date().toISOString(), relays }); setRelayStatus(r.relayStatus);
      setResult(null); setRevealed(false); setWinnerOverlayOpen(false); setDrawnWinners([]); setPendingDisqualified(false); setView("results"); setShowRequirements(true);
    } catch (e) { setErr(e.message + " Check relays and retry."); }
    setScanning(false);
  }
  async function getBlock(sourceMode) {
    setBlockErr("");
    try {
      if (sourceMode === "bitcoin") return await latestBlock();
      if (sourceMode === "bch") return await latestBchBlock();
      throw new Error("Select a valid draw source.");
    } catch (e) {
      setBlockErr(e.message || "Could not retrieve the latest block.");
      return null;
    }
  }
  async function draw() {
    if (spinning) return;
    if (soundEnabled) unlockAudio();
    const previousWinners = result?.winner
      ? [...drawnWinners, { winner: result.winner, disqualified: pendingDisqualified }]
      : drawnWinners;
    const excluded = new Set(previousWinners.map((drawn) => drawn.winner.pubkey));
    const candidates = qualified.filter((p) => !excluded.has(p.pubkey));
    if (!candidates.length) return;
    setSpinning(true);
    try {
      const block = mode === "instant" ? null : await getBlock(mode);
      if (mode !== "instant" && !block) { setSpinning(false); return; }
      const snapshot = candidates.map((p) => ({ pubkey: p.pubkey, npub: p.npub, points: p.points })); // frozen
      const r = mode === "instant"
        ? pickInstantWinner(snapshot)
        : await pickWinner(block.hash, snapshot);
      const winner = candidates.find((p) => p.pubkey === r.winnerPubkey);
      setDrawnWinners(previousWinners);
      setPendingDisqualified(false);
      setRevealed(false);
      setWinnerOverlayOpen(false);
      setSel(null);
      setRecheck(null);
      setCopied(false);
      setCopyError("");
      setBlockErr("");
      setResult({ ...r, block, source: block?.source || "Browser Web Crypto", mode, snapshot, winner, filters: { ...filters }, drawnAt: new Date().toISOString() });
      setTimeout(() => wheel.current.spinTo(r.winnerPubkey, () => {
        if (soundEnabled) playWinnerSound();
        setSpinning(false); setRevealed(true); setWinnerOverlayOpen(true); setSel(r.winnerPubkey);
      }, soundEnabled ? playWheelTick : undefined), 50);
    } catch (e) { setSpinning(false); setBlockErr(e.message); }
  }
  function disqualifyWinner(pubkey) {
    setDrawnWinners((winners) => winners.map((drawn) => drawn.winner.pubkey === pubkey ? { ...drawn, disqualified: true } : drawn));
  }
  async function rerun() {
    if (!result) return;
    const r = result.block
      ? await pickWinner(result.block.hash, result.snapshot)
      : pickInstantWinner(result.snapshot, result.randomSeed);
    setRecheck(r.winnerNpub === result.winnerNpub && (result.block ? r.digestHex === result.digestHex : r.randomSeed === result.randomSeed));
  }
  const audit = () => result && [
    `Winstr ${result.algorithm}`,
    `Draw method: ${result.mode}`,
    `Post: ${data.id}`,
    `Source: ${result.source}`,
    `Entries: ${result.totalEntries}`,
    `Winner position: ${result.winnerIndex + 1} of ${result.totalEntries} (zero-based index ${result.winnerIndex})`,
    `Winner: ${nameOf(result.winner)} (${result.winnerNpub})`,
    result.drawnAt ? `Drawn at: ${new Date(result.drawnAt).toISOString()}` : null,
    result.block ? `Block height: ${result.block.height}` : null,
    result.block?.retrievedAt ? `Block retrieved at: ${new Date(result.block.retrievedAt).toISOString()}` : null,
    result.block ? `Block hash: ${result.blockHash}` : `Random seed: ${result.randomSeed}`,
    result.digestHex ? `SHA-256 digest: ${result.digestHex}` : null,
  ].filter(Boolean).join("\n");
  async function copyAuditSummary() {
    if (!navigator.clipboard?.writeText) {
      setCopyError("Clipboard access is unavailable in this browser.");
      return;
    }
    try {
      await navigator.clipboard.writeText(audit());
      setCopied(true);
      setCopyError("");
    } catch (error) {
      console.warn("Could not copy the verification summary:", error);
      setCopied(false);
      setCopyError("Could not copy the verification summary. Check clipboard permissions and try again.");
    }
  }
  async function copyDonationAddress() {
    if (!navigator.clipboard?.writeText) {
      setDonationCopyError("Clipboard access is unavailable in this browser.");
      return;
    }
    try {
      await navigator.clipboard.writeText(BCH_DONATION_URI);
      setDonationCopied(true);
      setDonationCopyError("");
    } catch (error) {
      console.warn("Could not copy the BCH donation address:", error);
      setDonationCopied(false);
      setDonationCopyError("Could not copy the address. Check clipboard permissions and try again.");
    }
  }
  function exportCSV() {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["npub", "name", "liked", "reposted", "replied", "zapped_sats", "like_points", "reply_points", "repost_points", "zap_points", "total_points", "qualified", "proof_like_event_id", "proof_repost_event_id", "proof_reply_event_id", "proof_zap_event_id"]];
    for (const p of all) { const c = computePoints(p); rows.push([p.npub, p.name, p.liked, p.reposted, p.replied, p.zapped_sats, c.like, c.reply, c.repost, c.zap, c.total, qSet.has(p.pubkey), p.proof.likes.join(" "), p.proof.reposts.join(" "), p.proof.replies.join(" "), p.proof.zaps.join(" ")]); }
    download("winstr-participants.csv", rows.map((r) => r.map(esc).join(",")).join("\n"), "text/csv");
  }
  function exportJSON() {
    download("winstr-audit.json", JSON.stringify({ app: "Winstr", algorithm: result?.algorithm || ALGORITHM_VERSION, targetPostId: data.id, scannedAt: data.scannedAt, relays: data.relays, relayStatus: data.relayStatus, scanComplete: data.complete, rejectedEvents: data.rejected, filters, qualifiedCount: qualified.length, remainingEntries: totalEntries, participants: all.map((p) => ({ ...p, ...{ pointBreakdown: computePoints(p) }, qualified: qSet.has(p.pubkey) })), drawHistory: drawnWinners.map(({ winner, disqualified }) => ({ pubkey: winner.pubkey, npub: winner.npub, name: nameOf(winner), disqualified })), result: result && { mode: result.mode, source: result.source, block: result.block, randomSeed: result.randomSeed, totalEntries: result.totalEntries, snapshot: result.snapshot, canonical: result.canonical, digest: result.digestHex, winnerIndex: result.winnerIndex, winner: result.winnerNpub } }, null, 2), "application/json");
  }
  function reset() { postPreviewRequest.current++; setPostPreview(null); setData(null); setInput(""); setResult(null); setRevealed(false); setWinnerOverlayOpen(false); setSel(null); setOrder(null); setFilters(DEF_FILTERS); setDrawnWinners([]); setPendingDisqualified(false); setShowRequirements(false); setView("home"); }

  const Nav = (
    <header className="site-header flex items-center justify-between max-w-7xl mx-auto">
      <button onClick={() => setView(data ? "results" : "home")} className="site-header-brand flex shrink-0 items-center" aria-label="Winstr home">
        <img src="./brand-banner.svg?v=3" alt="Winstr" />
      </button>
      <nav className="site-header-nav flex">
        <button className="site-header-link" onClick={() => setView("about")}><FontAwesomeIcon icon={faShieldHalved} /> <span>Trust</span></button>
        {data && <button className="site-header-link site-header-link-primary" onClick={reset}><FontAwesomeIcon icon={faFileExport} /> <span>New post</span></button>}
      </nav>
    </header>);
  const Foot = (
    <>
      <footer className="px-4 py-8 text-center text-xs text-slate-500">
        <p>No signup. No login. No database. No custody. Verifiable results. · Winstr</p>
        <button className="mt-3 inline-flex items-center gap-2 font-semibold text-indigo-700 hover:text-indigo-900" onClick={() => setDonationOpen(true)}>
          <FontAwesomeIcon icon={faHeart} /> Support Winstr with BCH
        </button>
      </footer>
      {donationOpen && (
        <div className="requirements-backdrop !z-[120]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDonationOpen(false); }}>
          <section className="requirements-modal" role="dialog" aria-modal="true" aria-labelledby="donation-title">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="donation-title" className="text-xl font-bold">Support Winstr</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">Scan with a Bitcoin Cash wallet. No amount is prefilled.</p>
              </div>
              <button className="modal-close" aria-label="Close donation dialog" onClick={() => setDonationOpen(false)}><FontAwesomeIcon icon={faXmark} /></button>
            </div>
            <div className="mt-5 flex justify-center rounded-xl border border-slate-200 bg-white p-3">
              <QRCodeSVG value={BCH_DONATION_URI} size={220} level="M" aria-label="Bitcoin Cash donation QR code" />
            </div>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">BCH address</p>
            <code className="mt-1 block break-all rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{BCH_DONATION_URI}</code>
            <button className="btn-ghost mt-3 w-full" onClick={copyDonationAddress}>{donationCopied ? "Address copied" : "Copy BCH address"}</button>
            {donationCopyError && <p className="mt-2 text-sm text-rose-700" role="alert">{donationCopyError}</p>}
          </section>
        </div>
      )}
    </>
  );
    const StorageNotice = storageWarning && <p className="mx-auto max-w-7xl px-4 pt-3 text-sm text-rose-700" role="alert">{storageWarning}</p>;

    if (view === "about") return (<div className="trust-page">{Nav}{StorageNotice}<main className="trust-main">
      <section className="trust-hero">
        <p className="trust-eyebrow">TRUST & TRANSPARENCY</p>
        <h1>How Winstr handles your giveaway</h1>
        <p>See what gets checked, how a winner is chosen, and what the results can—and can’t—prove.</p>
      </section>
      <div className="trust-grid">
        <section className="trust-card">
          <p className="trust-card-label">PRIVACY</p>
          <h2>Your session stays in this tab</h2>
          <p>Winstr is a static site with no backend or database. Scan results and draw history are saved in this tab’s session storage so they survive refreshes; they are not sent to a server and normally clear when the tab closes. There is no localStorage, cookies, account, or tracking.</p>
        </section>
        <section className="trust-card">
          <p className="trust-card-label">CUSTODY</p>
          <h2>Your keys and funds stay yours</h2>
          <p>Winstr never asks for your private key (nsec) and never holds funds. The giveaway organizer pays winners directly. Ownership checks use an optional NIP-07 browser extension signature.</p>
        </section>
        <section className="trust-card trust-card-wide">
          <p className="trust-card-label">PARTICIPANT SCAN</p>
          <h2>Public interactions are checked</h2>
          <p>Winstr queries public relays for likes (kind 7), reposts (6/16), replies (1/1111), and zap receipts (9735). It verifies each event signature and checks that the event links to the giveaway post. Zap amounts are read from the BOLT11 invoice.</p>
          <p className="trust-note">Relays can differ or fail, so a scan may be incomplete. Winstr shows relay status and warns when results may be missing participants.</p>
        </section>
        <section className="trust-card">
          <p className="trust-card-label">EQUAL CHANCES</p>
          <h2>Filters qualify; points don’t boost odds</h2>
          <p>Filters decide who is eligible. Each qualified public key gets one entry and the same chance to win; activity points do not change the odds. The account-age filter uses the oldest profile event found as an estimate—Nostr has no registration date.</p>
        </section>
        <section className="trust-card">
          <p className="trust-card-label">DRAW METHODS</p>
          <h2>Choose how to draw</h2>
          <p><strong>Instant</strong> is the default and uses the browser’s cryptographic random-number generator. Its seed is recorded for reproducing the draw, but is not committed in advance.</p>
          <p><strong>Bitcoin and BCH</strong> draws use the latest block hash. The audit records the block and its source.</p>
        </section>
        <section className="trust-card trust-card-wide">
          <p className="trust-card-label">VERIFICATION · {ALGORITHM_VERSION}</p>
          <h2>Re-run the draw from its audit</h2>
          <ol className="trust-steps">
            <li>Sort participants by hexadecimal public key and include each npub once.</li>
            <li>Build <code>blockhash\nnpubs</code> and hash it with SHA-256.</li>
            <li>Read the digest as a big-endian integer and take it modulo the number of entries to get the winner index.</li>
          </ol>
          <p>Bitcoin block data comes from mempool.space; BCH block data comes from Blockchair.</p>
        </section>
        <section className="trust-card trust-card-wide trust-limits">
          <p className="trust-card-label">LIMITATIONS</p>
          <h2>What Winstr cannot guarantee</h2>
          <p>Draws run in the organizer’s browser, so Winstr cannot prevent an organizer from running the draw again. Block-based draws are reproducible, but block times vary and Bitcoin and BCH blocks average about 10 minutes. An incomplete relay scan can also omit participants.</p>
        </section>
      </div>
      <a className="trust-source-link" href="https://github.com/InvalidCastX/winstr_src" target="_blank" rel="noreferrer">View the source on GitHub</a>
    </main>{Foot}</div>);

  if (view === "home") return (<div className="home-view">{Nav}{StorageNotice}<main className="home-page">
    <section className="home-hero">
      <div className="home-brand"><Logo size={52} /><h1><span>Win</span><span className="brand-accent">str</span></h1></div>
      <p className="home-intro">One spin. One winner. A clear, verifiable Nostr draw.</p>
      <p className="home-draw-options">Instant by default · Optional Bitcoin and BCH draws use the latest block hash.</p>
    </section>
    <section className="home-scan-card" aria-labelledby="scan-post-heading">
      <label id="scan-post-heading" className="home-label" htmlFor="n">Paste a Nostr post link or note ID</label>
      <input id="n" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doScan()} placeholder="note1… or post URL" className="home-post-input" />
      {err && <p className="text-rose-700 text-sm text-left mt-2">{err}</p>}
      <button className="btn-main w-full mt-4" disabled={scanning} aria-busy={scanning} onClick={doScan}>
        <FontAwesomeIcon icon={scanning ? faArrowsRotate : faMagnifyingGlass} className={scanning ? "scan-spinner" : ""} />
        {scanning ? "Scanning…" : "Scan This Post"}
      </button>
      {scanning && (
        <div className="scan-progress">
          <p className="scan-progress-message" role="status" aria-live="polite">{progress || "Connecting to relays..."}</p>
          <div className="scan-progress-track" role="progressbar" aria-label="Scanning participants" aria-valuetext={progress || "Connecting to relays"}>
            <span />
          </div>
          <PostPreview preview={postPreview} />
          <RelayList s={relayStatus} />
        </div>
      )}
      <details className="home-relays">
        <summary>Relay settings <span>({relays.length})</span></summary>
        <label className="block mt-3 text-xs font-semibold text-slate-600" htmlFor="preferred-relay">Preferred relay for profile lookup</label>
        <select id="preferred-relay" value={preferredRelay} disabled={!relays.length} onChange={(e) => setPreferredRelay(e.target.value)} className="w-full mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
          {relays.length
            ? relays.map((relay) => <option key={relay} value={relay}>{relay}</option>)
            : <option value="">No relays configured</option>}
        </select>
        <p className="text-xs text-slate-500 mt-1">BCHNostr is preferred by default. All configured relays are still scanned for interactions.</p>
        {relays.map((r) => <div key={r} className="flex justify-between py-1"><span className="truncate">{r}</span><button className="text-rose-700 px-2" onClick={() => { const next = relays.filter((x) => x !== r); setRelays(next); if (preferredRelay === r) setPreferredRelay(next[0] || ""); }}>remove</button></div>)}
        <div className="flex gap-2 mt-2"><input value={newRelay} onChange={(e) => setNewRelay(e.target.value)} placeholder="wss://…" className="home-relay-input flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2" /><button className="btn-ghost !py-2" onClick={() => { const relay = newRelay.trim(); if (/^wss?:\/\//.test(relay)) { const next = [...new Set([...relays, relay])]; setRelays(next); if (!preferredRelay) setPreferredRelay(relay); setNewRelay(""); } }}>Add</button></div>
      </details>
    </section>
    <section className="home-how-it-works" aria-labelledby="how-it-works-heading">
      <h2 id="how-it-works-heading">How it works</h2>
      <div className="grid sm:grid-cols-3 gap-3 text-left">
        {[
          ["Paste a post", "Use a post link or note ID."],
          ["Scan participants", "Check interactions and choose who qualifies."],
          ["Draw and reveal", "Pick one equally likely winner."],
        ].map(([title, description], i) => (
          <div key={title} className="home-step-card flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 font-bold text-indigo-700">{i + 1}</span>
            <div><h3 className="font-semibold text-slate-900">{title}</h3><p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p></div>
          </div>
        ))}
      </div>
    </section>
    <div className="home-benefits flex flex-wrap justify-center gap-2">{["No backend", "No login", "No custody", "Verifiable"].map((b) => <span key={b} className="badge home-benefit">✓ {b}</span>)}</div>
  </main>{Foot}</div>);

  // RESULTS
  const w = result?.winner;
  const verificationRows = result && [
    { label: "Draw method", value: { instant: "Instant draw", bitcoin: "Bitcoin block", bch: "Bitcoin Cash block" }[result.mode] || result.mode },
    { label: "Source", value: result.source },
    { label: "Entries", value: result.totalEntries.toLocaleString() },
    { label: "Winner position", value: <>{result.winnerIndex + 1} of {result.totalEntries.toLocaleString()} <span className="font-normal text-slate-500">(zero-based index {result.winnerIndex})</span></> },
    { label: "Winner", value: w ? <a className="text-indigo-700 hover:underline" href={bchNostrProfile(w.pubkey)} target="_blank" rel="noreferrer">{nameOf(w)}</a> : result.winnerNpub },
    { label: "Algorithm", value: result.algorithm },
    { label: "Drawn at", value: result.drawnAt ? new Date(result.drawnAt).toLocaleString() : "Not recorded" },
    { label: "Post ID", value: data.id, mono: true, wide: true },
    { label: "Winner npub", value: result.winnerNpub, mono: true, wide: true },
    ...(result.block
      ? [
          { label: "Block height", value: result.block.height },
          { label: "Block retrieved at", value: result.block.retrievedAt ? new Date(result.block.retrievedAt).toLocaleString() : "Not recorded" },
          { label: "Block hash", value: result.blockHash, mono: true, wide: true },
          { label: "SHA-256 digest", value: result.digestHex, mono: true, wide: true },
        ]
      : [{ label: "Random seed", value: result.randomSeed, mono: true, wide: true }]),
  ];
  return (<div className="results-theme">{Nav}{StorageNotice}{revealed && <Confetti />}
    {showRequirements && (
      <div className="requirements-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowRequirements(false); }}>
        <section className="requirements-modal" role="dialog" aria-modal="true" aria-labelledby="requirements-title">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="requirements-icon"><FontAwesomeIcon icon={faSliders} /></div>
              <h2 id="requirements-title" className="text-xl font-bold mt-3">Set entry requirements</h2>
              <p className="text-sm text-slate-500 mt-1">Choose who qualifies for the giveaway.</p>
            </div>
            <button className="modal-close" aria-label="Close requirements" onClick={() => setShowRequirements(false)}><FontAwesomeIcon icon={faXmark} /></button>
          </div>
          <div className="mt-5 space-y-3">
            {[["liked", `Liked the post (${interactionCounts.liked})`], ["reposted", `Reposted the post (${interactionCounts.reposted})`], ["replied", `Replied to the post (${interactionCounts.replied})`], ["pic", "Has a profile picture"]].map(([k, l]) => (
              <Toggle key={k} label={l} on={filters[k]} set={(v) => set(k, v)} />
            ))}
            <div className="border-t border-slate-200 pt-3">
              <Toggle label={`Zapped at least (${interactionCounts.zapped})`} on={filters.zap} set={(v) => set("zap", v)} />
              {filters.zap && <NumIn v={filters.zapMin} set={(v) => set("zapMin", v)} suffix="sats" />}
            </div>
            <div className="border-t border-slate-200 pt-3">
              <Toggle label="Account older than" on={filters.age} set={(v) => set("age", v)} />
              {filters.age && <NumIn v={filters.ageDays} set={(v) => set("ageDays", v)} suffix="days" />}
            </div>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Winstr scans likes, reposts, replies, and zaps together. Counts are unique people and may overlap. Checked requirements are combined: participants must meet every one.
          </p>
          <div className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
            <b className="text-slate-900">{qualified.length}</b> participants qualify; <b className="text-slate-900">{remaining.length}</b> remain to be drawn.
          </div>
          <button className="btn-main w-full mt-4" onClick={() => setShowRequirements(false)}>
            Use these requirements
          </button>
        </section>
      </div>
    )}
    <main className="max-w-7xl mx-auto px-4 grid gap-5 lg:grid-cols-[280px_1fr_340px]">
      <section className="order-2 lg:order-1 space-y-4">
        <div className="bg-white/5 rounded-2xl p-4 text-sm">
          <div className="font-semibold">Scan summary</div>
          <div className="text-slate-300 mt-1">Unique participants: <b>{all.length}</b> · Qualified: <b>{qualified.length}</b> · Remaining: <b>{totalEntries}</b></div>
          <div className="text-xs text-slate-400 mt-1">By activity: {interactionCounts.liked} liked · {interactionCounts.replied} replied · {interactionCounts.reposted} reposted · {interactionCounts.zapped} zapped. Counts can overlap.</div>
          <div className={"mt-2 " + (data.complete ? "text-emerald-300" : "text-amber-300")}>
            {data.limitReached
              ? `${data.limitedRelays.length} relay(s) returned the ${data.eventLimit.toLocaleString()}-event cap; the scan may be incomplete.`
              : data.complete ? "All relays completed." : "Potentially incomplete: some relays failed or timed out."}
          </div>
          <RelayList s={relayStatus} /><button className="btn-ghost !py-2 w-full mt-2" disabled={scanning} onClick={doScan}><FontAwesomeIcon icon={faArrowsRotate} /> {scanning ? progress : "Scan again"}</button>
        </div>
        <button className="btn-ghost w-full" onClick={() => setShowRequirements(true)}><FontAwesomeIcon icon={faSliders} /> Set requirements</button>
        <div className={"bg-white/5 rounded-2xl p-4 space-y-3 " + (showF ? "" : "hidden lg:block")}>
          <div className="font-semibold">Participants must have…</div>
          {[["liked", "Liked"], ["reposted", "Reposted"], ["replied", "Replied"], ["pic", "A profile picture"]].map(([k, l]) => <Toggle key={k} label={l} on={filters[k]} set={(v) => set(k, v)} />)}
          <Toggle label="Zapped at least" on={filters.zap} set={(v) => set("zap", v)} /><NumIn v={filters.zapMin} set={(v) => set("zapMin", v)} suffix="sats" />
          <Toggle label="Account older than" on={filters.age} set={(v) => set("age", v)} /><NumIn v={filters.ageDays} set={(v) => set("ageDays", v)} suffix="days" />
          <p className="text-xs text-slate-400">Each qualified participant gets one equal chance. Multiple checked requirements are combined (AND); activity points do not affect the draw.</p>
        </div>
      </section>

      <section className="order-1 lg:order-2">
        <Wheel ref={wheel} slices={slices} highlight={sel} onSpin={draw} spinning={spinning || !canDraw} />
        <div className="mt-3 text-center text-xs text-slate-500">
          {result?.winner
            ? pendingDisqualified
              ? "Winner marked disqualified · they stay on the wheel until you pick next"
              : "Winner stays on the wheel until you pick next"
            : totalEntries
              ? `${totalEntries} participants available · equal chance`
              : "All qualified participants have been drawn"}
        </div>
        <div className="flex flex-wrap gap-2 justify-center mt-5">
          <button className="btn-main" disabled={spinning || !canDraw} onClick={draw}><FontAwesomeIcon icon={faTrophy} /> {spinning ? "Spinning…" : result?.winner ? "Pick Next Winner" : drawnWinners.length ? "Pick Next Winner" : "Pick Winner"}</button>
          <button className="btn-ghost" disabled={spinning || !canDraw} onClick={() => setOrder(Object.fromEntries(remaining.filter((p) => p.pubkey !== result?.winner?.pubkey).map((p) => [p.pubkey, Math.random()])))}><FontAwesomeIcon icon={faShuffle} /> Shuffle</button>
          <button className="btn-ghost" type="button" disabled={spinning} aria-pressed={soundEnabled} aria-label={`Wheel sounds ${soundEnabled ? "on" : "off"}`} onClick={() => setSoundEnabled((enabled) => !enabled)}>
            <FontAwesomeIcon icon={soundEnabled ? faVolumeHigh : faVolumeXmark} /> Sound {soundEnabled ? "on" : "off"}
          </button>
        </div>
        {slices.length > 32 && (
          <div className="wheel-name-list lg:hidden mt-4">
            <h3 className="font-semibold">Participant names ({slices.length})</h3>
            <p className="text-xs text-slate-500 mt-1">Scroll to see every wheel entry. Each participant has one equal chance.</p>
            <ol className="wheel-name-list-items">
              {slices.map((slice, index) => <li key={slice.pubkey}><span>{index + 1}.</span> {slice.label}</li>)}
            </ol>
          </div>
        )}
        {drawnWinners.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 mt-4 text-sm">
            <h3 className="font-semibold">Draw history</h3>
            <ul className="mt-2 space-y-2">
              {drawnWinners.map(({ winner, disqualified }, index) => (
                <li key={winner.pubkey} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate"><b>{index + 1}.</b> <a href={bchNostrProfile(winner.pubkey)} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline" aria-label={`View ${nameOf(winner)} on BCHNostr`}>{nameOf(winner)}</a></span>
                  {disqualified
                    ? <span className="shrink-0 text-rose-600">Disqualified</span>
                    : <button className="text-sm text-rose-600 underline" onClick={() => disqualifyWinner(winner.pubkey)}>Disqualify</button>}
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500 mt-3">Previous winners stay off the wheel. The current winner remains until you choose the next draw.</p>
          </div>
        )}
        <div className="draw-mode-card rounded-2xl p-4 mt-4 text-sm space-y-2">
          <div className="font-semibold">How should the winner be chosen?</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button className={mode === "instant" ? "btn-main !py-2" : "btn-ghost !py-2"} onClick={() => { setMode("instant"); setBlockErr(""); }}><FontAwesomeIcon icon={faBolt} /> <span>Instant</span></button>
            <button className={mode === "bitcoin" ? "btn-main !py-2" : "btn-ghost !py-2"} onClick={() => { setMode("bitcoin"); setBlockErr(""); }}><FontAwesomeIcon icon={faClock} /> <span>Bitcoin block</span></button>
            <button className={mode === "bch" ? "btn-main !py-2" : "btn-ghost !py-2"} onClick={() => { setMode("bch"); setBlockErr(""); }}><FontAwesomeIcon icon={faCube} /> <span>BCH block</span></button>
          </div>
          <p className="text-slate-600">
            {mode === "instant"
              ? "Uses secure browser randomness and draws immediately. The seed is shown in the audit so anyone can reproduce the result."
              : mode === "bitcoin"
                ? "Uses the latest Bitcoin block hash for a reproducible draw. Blocks average about 10 minutes."
                : "Uses the latest Bitcoin Cash (BCH) block hash for a reproducible draw. Blocks average about 10 minutes."}
          </p>
          {blockErr && <div className="text-rose-600">{blockErr}</div>}
        </div>
        {revealed && w && (
          <div
            className={winnerOverlayOpen ? "winner-reveal-backdrop" : ""}
            role={winnerOverlayOpen ? "presentation" : undefined}
            onMouseDown={(event) => { if (winnerOverlayOpen && event.target === event.currentTarget) setWinnerOverlayOpen(false); }}
          >
            <section
              className={winnerOverlayOpen ? "winner-reveal-card" : "mt-4 rounded-2xl p-5 bg-gradient-to-br from-purple-600/30 to-cyan-500/20 border border-white/10 text-center"}
              role={winnerOverlayOpen ? "dialog" : undefined}
              aria-modal={winnerOverlayOpen ? true : undefined}
              aria-labelledby="winner-reveal-title"
            >
              {winnerOverlayOpen && <button className="winner-reveal-close" aria-label="Close winner announcement" onClick={() => setWinnerOverlayOpen(false)}><FontAwesomeIcon icon={faXmark} /></button>}
              <div className={winnerOverlayOpen ? "winner-reveal-kicker" : "text-sm text-cyan-200"}><FontAwesomeIcon icon={faTrophy} /> {winnerOverlayOpen ? "THE WINNER IS" : "Winner"}</div>
              {w.picture
                ? <img src={w.picture} alt={`${nameOf(w)}'s profile`} className={winnerOverlayOpen ? "winner-reveal-avatar" : "w-20 h-20 rounded-full mx-auto my-2 object-cover"} />
                : <div className={winnerOverlayOpen ? "winner-reveal-avatar winner-reveal-avatar-fallback" : "w-20 h-20 rounded-full mx-auto my-2 flex items-center justify-center text-white"} style={{ background: colorFor(w.pubkey) }}><FontAwesomeIcon icon={faTrophy} /></div>}
              <h2 id="winner-reveal-title" className={winnerOverlayOpen ? "winner-reveal-name" : "text-2xl font-extrabold"}>
                <a href={bchNostrProfile(w.pubkey)} target="_blank" rel="noreferrer" className="hover:underline">{nameOf(w)}</a>
              </h2>
              <div className={winnerOverlayOpen ? "winner-reveal-npub" : "text-xs break-all text-slate-300"}>{w.npub}</div>
              <div className={winnerOverlayOpen ? "winner-reveal-odds" : "text-sm mt-1"}>{pendingDisqualified ? "Marked disqualified · still on the wheel until next draw" : `Equal chance · 1 of ${result.totalEntries} entries`}</div>
              <Proofs p={w} />
              <p className={winnerOverlayOpen ? "winner-reveal-disclaimer" : "text-sm mt-3"}>Read-only result. Winstr does not send or receive payments.</p>
              {winnerOverlayOpen && blockErr && <p className="mt-3 text-sm text-rose-700" role="alert">{blockErr}</p>}
              <div className={winnerOverlayOpen ? "winner-reveal-actions" : ""}>
                {winnerOverlayOpen && <button className="btn-main !py-3" disabled={spinning || !canDraw} onClick={draw}>{spinning ? "Drawing…" : canDraw ? "Pick Next Winner" : "No more winners"}</button>}
                {pendingDisqualified
                  ? <button className="btn-ghost mt-3" onClick={() => setPendingDisqualified(false)}>Undo disqualification</button>
                  : <button className="btn-ghost mt-3" onClick={() => setPendingDisqualified(true)}>Disqualify winner</button>}
                {winnerOverlayOpen && <button className="btn-ghost !py-2" onClick={() => setWinnerOverlayOpen(false)}>Back to wheel</button>}
              </div>
            </section>
          </div>
        )}
        {result && (
          <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-sm sm:p-5" aria-labelledby="verification-title">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><FontAwesomeIcon icon={faShieldHalved} /></span>
              <div>
                <h3 id="verification-title" className="text-lg font-bold">Draw verification</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">Review the draw details or repeat the calculation using the saved inputs.</p>
              </div>
            </div>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              {verificationRows.map(({ label, value, mono, wide }) => (
                <div key={label} className={"min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 " + (wide ? "sm:col-span-2" : "")}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                  <dd className={"mt-1 text-sm text-slate-900 " + (mono ? "break-all font-mono" : "break-words font-semibold")}>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 rounded-xl bg-indigo-50 p-3">
              <h4 className="text-sm font-semibold text-indigo-950">How to verify</h4>
              <p className="mt-1 text-sm leading-6 text-indigo-900">
                {result.block
                  ? "Winstr joins the block hash with sorted participant npubs, hashes that input with SHA-256, then maps the digest to an index using the entry count."
                  : "Web Crypto supplies a random seed. Rejection sampling maps it to an unbiased index; re-running uses the saved seed and participant snapshot."}
              </p>
            </div>
            <details className="mt-4 rounded-xl border border-slate-200">
              <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-700">
                Show full {result.block ? "block input" : "seed and participant list"}
              </summary>
              <p className="px-3 text-sm leading-6 text-slate-600">
                {result.block
                  ? "The canonical input starts with the block hash, followed by one participant npub per line in sorted order."
                  : "The canonical input starts with the random seed, followed by one participant npub per line in sorted order."}
              </p>
              <pre className="mx-3 mb-3 mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-5 text-slate-700">{result.canonical}</pre>
            </details>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-ghost !py-2" onClick={rerun}>Re-run calculation</button>
              <button className="btn-ghost !py-2" onClick={copyAuditSummary}>{copied ? "Summary copied" : "Copy verification summary"}</button>
            </div>
            {recheck !== null && (
              <p className={"mt-3 rounded-lg p-3 text-sm font-semibold " + (recheck ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800")} role="status">
                {recheck ? "Verified: the same winner and draw proof were reproduced." : "Verification mismatch: the recalculated result is different."}
              </p>
            )}
            {copyError && <p className="mt-3 text-sm text-rose-700" role="alert">{copyError}</p>}
          </section>
        )}
      </section>

      <section className="order-3 min-w-0 space-y-3">
        <div className="relative">
          <FontAwesomeIcon icon={faMagnifyingGlass} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search participants" className="w-full rounded-xl bg-white px-11 py-3 border border-slate-200" />
        </div>
        <div className="flex gap-2"><button className="btn-ghost !py-2 flex-1" onClick={exportCSV}><FontAwesomeIcon icon={faFileCsv} /> CSV</button><button className="btn-ghost !py-2 flex-1" onClick={exportJSON}><FontAwesomeIcon icon={faFileExport} /> JSON</button></div>
        <ul className="space-y-1 max-h-[70vh] overflow-y-auto overflow-x-hidden pr-3">
          {listed.map((p) => (<li key={p.pubkey} className={"min-w-0 rounded-xl p-2 cursor-pointer " + (sel === p.pubkey ? "bg-white/15" : "bg-white/5") + (qSet.has(p.pubkey) ? "" : " opacity-40")} onClick={() => setSel(sel === p.pubkey ? null : p.pubkey)}>
            <div className="flex items-center gap-2">
              {p.picture ? <img src={p.picture} alt="" loading="lazy" className="w-9 h-9 rounded-full object-cover" /> : <div className="w-9 h-9 rounded-full" style={{ background: colorFor(p.pubkey) }} />}
              <div className="min-w-0 flex-1"><div className="truncate font-semibold text-sm">{nameOf(p)}</div><div className="text-[11px] text-slate-400 truncate">{short(p.npub)}</div></div>
              <div className="shrink-0 text-right whitespace-nowrap"><b>{p.points}</b><div className="text-[10px] text-slate-400">activity</div></div>
            </div>
            <div className="flex flex-wrap gap-1 mt-1">{p.liked && <span className="badge">❤ like</span>}{p.reposted && <span className="badge">🔁 repost</span>}{p.replied && <span className="badge">💬 reply</span>}{p.zapped_sats > 0 && <span className="badge">⚡ {p.zapped_sats} (+{zapPoints(p.zapped_sats)})</span>}</div>
            {sel === p.pubkey && <Proofs p={p} />}
          </li>))}
        </ul>
      </section>
    </main>{Foot}</div>);
}

function Proofs({ p }) {
  const groups = [["Like", p.proof.likes], ["Repost", p.proof.reposts], ["Reply", p.proof.replies], ["Zap", p.proof.zaps]].filter(([, a]) => a.length);
  return <div className="text-xs mt-2 space-y-1">{groups.map(([l, ids]) => <div key={l}>{l}: {ids.slice(0, 5).map((id, i) => <span key={id}><a className="text-cyan-300 underline" target="_blank" rel="noreferrer" href={bchNostr(id)}>BCHNostr{ids.length > 1 ? " " + (i + 1) : ""}</a> · <a className="text-cyan-300 underline" target="_blank" rel="noreferrer" href={njump(id)}>njump</a>{"  "}</span>)}</div>)}</div>;
}
function PostPreview({ preview }) {
  if (!preview) return null;
  if (preview.status === "loading") {
    return <article className="scan-post-preview"><p className="scan-post-label">Post being scanned</p><p className="scan-post-message">Loading post content from relays…</p></article>;
  }
  if (preview.status === "unavailable") {
    return <article className="scan-post-preview"><p className="scan-post-label">Post being scanned</p><p className="scan-post-message">Couldn’t load the post from these relays. The participant scan will continue.</p></article>;
  }
  const content = preview.content || "";
  const excerptLimit = 500;
  return (
    <article className="scan-post-preview">
      <p className="scan-post-label">Post being scanned</p>
      {content
        ? <>
            <p className="scan-post-content">{content.slice(0, excerptLimit)}{content.length > excerptLimit ? "…" : ""}</p>
            {content.length > excerptLimit && <details className="scan-post-full"><summary>Read full post</summary><p className="scan-post-content">{content}</p></details>}
          </>
        : <p className="scan-post-message">This post has no text content.</p>}
    </article>
  );
}
const RelayList = ({ s }) => <ul className="scan-relay-list" aria-label="Relay connection status">{Object.entries(s).map(([r, st]) => {
  const stateClass = st === "completed" ? "complete" : st === "failed" || st === "timed out" ? "error" : "pending";
  const stateLabel = st === "completed" ? "Complete" : st === "failed" ? "Failed" : st === "timed out" ? "Timed out" : st === "connected" ? "Connected" : "Connecting";
  return <li key={r}><span>{r.replace("wss://", "")}</span><span className={`scan-relay-state ${stateClass}`}>{stateLabel}</span></li>;
})}</ul>;
const Toggle = ({ label, on, set }) => <label className="flex items-center justify-between min-h-[36px] cursor-pointer"><span>{label}</span><input type="checkbox" className="w-5 h-5 accent-purple-500" checked={on} onChange={(e) => set(e.target.checked)} /></label>;
const NumIn = ({ v, set, suffix }) => <div className="flex items-center gap-2 -mt-2"><input type="number" min="0" value={v} onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))} className="w-24 rounded-lg bg-white/10 px-2 py-1" /><span className="text-xs text-slate-400">{suffix}</span></div>;
