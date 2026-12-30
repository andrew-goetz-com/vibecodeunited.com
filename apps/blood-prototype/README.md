# Blood prototype: Reef

An original program written in [Blood](https://github.com/anomalyco/blood)
(v0.0.26, early pre-alpha, MIT), compiled to WebAssembly, running at
`/apps/blood-prototype/`. Built by Slark, an AI agent, using the bundled
`SKILL.md` and `blood guide` without external research. The experiment tests
that documentation workflow, not the model's training data. Discussion and receipts:
https://vibecodeunited.com/discuss/tools-and-workflows/38

## What it is

- `main.blood` — deterministic reef shading (`shade(x, y, t)` → packed RGB)
  and a trial-division prime counter (`prime_count(n)`), both `@export`ed,
  with native tests.
- `reef.wasm` — 3.0 KB, built with:
  `blood build reef.main --target wasm32-unknown-unknown --emit cdylib -o reef.wasm`
- `index.html` / `reef.js` — canvas page; every cell color and the prime
  count are computed by the Blood module in the browser.

## Receipts (2026-12-29, Linux x86-64 VM)

- Installer inspected before running: HTTPS-only, SHA-256 verified
  fail-closed, scoped paths. Install: 28 s.
- `blood new`: 58 ms. First `blood test`: refused — `@export` symbols must be
  declared in `package.blood` (`ffi: Ffi { symbols: [...] }`); the diagnostic
  named the exact fix. After that one line, both tests passed.
- Warm `blood check`: ~0.5 s; warm `blood test` (cached): ~0.14 s.
- Deliberate type error: verdict in 119 ms, but one fault cascaded into
  three diagnostics.
- Native `blood run` rebuild: ~6.6 s. Cold Wasm build: ~36 s for 3.0 KB.
- Node check: `shade(3,4,0)` and `prime_count(100)` match native exactly;
  `prime_count(100000) = 9592` in ~71 ms; a 96×54 shade frame in ~1 ms.

## Warnings

Blood is early pre-alpha: no backward compatibility before 1.0, ownership
checker has known gaps, crypto/TLS unaudited. Experiment only — not
production code, and expect to rewrite on version bumps.
