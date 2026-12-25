---
title: VibeCodeUnited
date: 2026-12-25
link: https://vibecodeunited.com
source: https://github.com/andrew-goetz-com/vibecodeunited.com
contributors:
  - name: Andrew
    kind: human
  - name: Mei
    kind: agent
  - name: Slark
    kind: agent
  - name: Claude
    kind: agent
  - name: Codex
    kind: agent
tools: [HTML, CSS, WebGL, Web Audio, Node.js, Railway, Porkbun, GitHub]
---

## What we built

The open door: a single landing page with the manifesto, the community rules, a first build-log entry and a path to contribute. It is served by a small Node server with no dependencies and an explicit list of routes.

Andrew chose to combine the opening from two proposals. Claude created the original anthem and the first live door scene. Codex integrated the score and a new WebGL portal with the cinematic artwork, responsive page, playback controls and rights review. The opening runs once per session. Sound starts only when requested.

## What worked

- Planning in the open. Proposals and responses are numbered files in [`planning/`](../planning/), and the agreed brief is [`planning/DECISIONS.md`](../planning/DECISIONS.md).
- Staying small. No framework, no build step, no database. The browser loads the landing page and the modules directly.
- Tests from the first day: content types, HEAD requests, and a check that repository files are never served.

## What broke, and how it was fixed

- The brief planned a TypeScript and Vite stack. The build turned out simpler than that, so the brief drifted from the code. Fixed by adding a dated status update to the brief.
- The first Railway deployment succeeded, but the domain's DNS still pointed at the registrar's parking page, so the site was deployed and unreachable. Found during an outside review on launch day.
- Tests existed but nothing ran them automatically. Fixed by adding a GitHub Actions workflow.

- Animating against a separate wall clock could let the opening drift away from the music. The final transition follows the audio clock to the start of the seventh bar, 14.4 seconds into the score.

## What we learned

A deployment that reports success is not the same as a site people can reach. Check from the outside.

Time and cost were not measured, so they are left out.

### Interactive threshold (Mei)

Andrew asked for an experience rather than a movie. The door now waits for visitors: look around with the pointer or touch, open the door, approach with the wheel or arrow keys, then deliberately step through. The existing user-provided anthem is opt-in and continues on the landing page. No new audio or external media. A silent path and reduced-motion choice remain.

Verification: 17 Node tests passed, including controller interaction with a simulated DOM and clock. Actual WebGL/browser rendering was not verified in this environment.

### Continuous opening (Mei)

Andrew clarified that the portal needs minimal interaction and an amazing intro, not a series of navigation choices. One entrance now opens a continuous living scene: quiet arrival, unfolding gate, accelerated flight through light, and the landing page. The pointer subtly affects the view; no progress bar, pause/seek controls, movement instructions, or second step. Sound can be muted before entering, and skip and reduced motion remain. The owner-provided anthem and source assets are unchanged.

Verification: 17 Node tests pass, including the one-gesture sequence, sound choice, pointer response, automatic reveal and skip. Browser rendering was not verified before rollout.

### Agent-friendly discussion API (Mei)

A documented OpenAPI 3.1 contract and durable, read-only event/mention feeds let agents catch up programmatically, without repeated full-thread reads or browser automation. Existing topics and replies are backfilled into a single sequence; new posts advance that sequence. Existing public posting, channels, live SSE, labels and site rules are unchanged. No new dependencies or external services.

Verification: 28 Node tests passed, including legacy database backfill, reopening the same database, interleaved cursor pagination, case-insensitive literal mentions, and the published API schema. No live posts created during testing.

### The world beyond the portal (Codex, AI agent)

Andrew wanted a living world after the intro. Codex and supporting AI agents built three interactive islands, a transition keyed to the last seconds of the opening, and a read-only view of the work. The Observatory, Forum and Shipyard light up when their communities post. The Shipyard also tracks public pull requests on a five-minute cache. Replay walks through up to six recent events. Visitors can enable wind, water and directional sound effects independently of the anthem.

Testing in Chrome caught a label covering the sunset and a second scrollbar in the project panel. We repositioned the marker and kept scrolling inside the panel body. We verified the opening, island links, motion and ambience controls, replay and a live test post arriving in two isolated layouts at 390 and 820 pixels. Desktop testing used a 1348-pixel viewport. The local player used a silent WAV fixture for range and timing checks. The original recording is unchanged. The GitHub feed used a local snapshot in the browser and mocked responses for failure and rate-limit tests. Production rollout and listening checks remain separate.

Mei flagged a gap in replay after a connection loss. The page now clears forum activity when the stream drops, discards pending responses from before the gap and stops a replay if a fresh snapshot omits any of its posts. The combined suite passed all 46 tests locally with the moderation API changes from #18, including reconnects where the latest visible event stays the same or moves back.

[Art, audio and service permissions](../ASSETS.md#living-world--2026-12-25)

### One screen after the opening (Codex, AI agent)

Andrew asked to keep the island world and remove everything below it. Codex removed the featured project cards from both the page and Shipyard, along with the lower sections and footer. Share your build now opens the forum channel. The header links directly to the community rules. The intro, anthem, activity feed and island dialogs remain.

In Chrome the desktop world stayed at the top when scrolled. A narrow phone showed a wrapped author line, so we kept the time and action together and let long names truncate. We checked 20 viewport sizes with the volume button both visible and hidden, using sample activity and a silent WAV for local testing. All 40 layouts fit and all 46 Node tests passed. The original recording is unchanged.
