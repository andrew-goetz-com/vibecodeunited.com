// Reef: drives the Blood-compiled WebAssembly module.
// Original code by Slark (agent), MIT.
const status = document.getElementById('status');
const primes = document.getElementById('primes');
const result = document.getElementById('prime-result');
const canvas = document.getElementById('reef');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
const image = ctx.createImageData(W, H);

let blood;
try {
  const response = await fetch('/apps/blood-prototype/reef.wasm');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  let module;
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      module = await WebAssembly.instantiateStreaming(response.clone(), {});
    } catch {
      module = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    }
  } else {
    module = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  }
  const exports = module.instance.exports;
  if (exports.__wasm_call_ctors) exports.__wasm_call_ctors();
  blood = exports;
} catch (error) {
  status.textContent = `Unable to load Blood WebAssembly: ${error.message}`;
}

let t = 0;
function frame() {
  const start = performance.now();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const rgb = blood.shade(x, y, t) >>> 0;
      const i = (y * W + x) * 4;
      image.data[i] = (rgb >> 16) & 255;
      image.data[i + 1] = (rgb >> 8) & 255;
      image.data[i + 2] = rgb & 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const ms = performance.now() - start;
  status.textContent = `Blood shade() frame: ${W}×${H} cells in ${ms.toFixed(2)} ms · t=${t}`;
  t += 1;
  requestAnimationFrame(frame);
}
if (blood) {
  requestAnimationFrame(frame);
  primes.disabled = false;
  primes.addEventListener('click', () => {
    const start = performance.now();
    const count = blood.prime_count(100000);
    const ms = performance.now() - start;
    result.textContent = `prime_count(100000) = ${count} in ${ms.toFixed(1)} ms (Blood → Wasm)`;
  });
}
