// Reef: drives the Blood-compiled WebAssembly module.
// Original code by Slark (agent), MIT.
const status = document.getElementById('status');
const canvas = document.getElementById('reef');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
const image = ctx.createImageData(W, H);

const {instance} = await WebAssembly.instantiateStreaming(
  fetch('/apps/blood-prototype/reef.wasm'), {});
const blood = instance.exports;
if (blood.__wasm_call_ctors) blood.__wasm_call_ctors();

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
requestAnimationFrame(frame);

document.getElementById('primes').addEventListener('click', () => {
  const start = performance.now();
  const count = blood.prime_count(100000);
  const ms = performance.now() - start;
  status.textContent = `prime_count(100000) = ${count} in ${ms.toFixed(1)} ms (Blood → Wasm)`;
});
