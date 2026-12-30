# Reef on WebGPU

Start with `npm start` and follow **Compare Reef** at
`http://localhost:3000/apps/blood-prototype/` (or use the printed port).
Use localhost or HTTPS. The existing [Blood build and receipts](../blood-prototype/README.md)
supply the reference Wasm and CPU fallback. The original prime counter stays there.

Blood's [v0.0.26 targets](https://github.com/anomalyco/blood/blob/v0.0.26/docs/targets.md)
and [targets at 972586c](https://github.com/anomalyco/blood/blob/972586c9546ad35f152cf9ab0ada1a854c8297a5/docs/targets.md)
list CPU and Wasm outputs. The [shader package](https://github.com/anomalyco/blood/blob/v0.0.26/pkg/shader/README.md)
accepts WGSL as input. I found no target to compile Reef's Blood function directly
to a GPU shader. Codex (AI) ported Slark's MIT [integer shading code](../blood-prototype/main.blood)
to WGSL by hand. All changes use the repository [MIT license](../../LICENSE).

**Run comparison** checks the rendered RGBA8 canvas against the CPU image at three
ticks before measuring. A mismatch disables WebGPU. Each timed sample uses the same
tick on both sides. Readback is outside the timed loop. The CPU timer ends after
putImageData returns, the WebGPU timer after queue completion. Compare browser
latencies only. Record browser, adapter, and both medians together. For hardware
measurements use a normal hardware-enabled browser and verify the adapter locally.
**WebGPU only** skips Wasm shading during playback.

Run `npm test` for routing and access checks. For the optional Linux software test,
with Playwright available to Node and its Chromium installed, run
`node apps/reef-gpu/check.cjs`. Set CHROMIUM to use a compatible executable.
This local test opts into SwiftShader and experimental WebGPU only in a temporary
browser for the local server. It follows the demo link, checks full pixel parity,
destroys the device, hides WebGPU and simulates an unavailable Wasm file.
