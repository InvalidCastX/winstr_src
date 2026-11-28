# Winstr
**One spin. One winner. Verifiable results.** A Nostr giveaway picker: static, client-side, no backend, no custody.

```
npm install
npm run dev      # local
npm test         # winner algorithm test
npm run build    # outputs dist/ for GitHub Pages / Cloudflare Pages / Vercel
```
Every qualified participant gets one equal entry. Instant draw is the default and uses browser cryptographic randomness; the audit records a replayable seed. Optional Bitcoin and BCH latest-block modes produce deterministic, reproducible results. See the in-app Trust page for details and limitations.

The scan checks likes, reposts, replies, and zaps together, then applies the selected requirements (all checked requirements must be met). Each relay returns up to 2,000 matching events; Winstr warns when a relay reaches that cap or fails.

`wss://relay.bchnostr.com` is the preferred profile relay by default and can be changed under Relays. All configured relays are still queried for interactions.

The current scan, filters, and draw history are saved in the current tab's `sessionStorage` so they survive a refresh. This data is not uploaded and is cleared when the tab's session ends.

The winner announcement includes the first 3.2 seconds of “Applause i” by thore, sourced from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Applause_i.ogg) and released into the public domain by its author via PDSounds.org.
