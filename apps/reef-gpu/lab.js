import {openGPU} from './gpu.js';

const el = id => document.getElementById(id);
const play = el('play');
const solo = el('solo');
const run = el('run');
const status = el('status');
const result = el('result');
const canvas = el('cpu');
const {width, height} = canvas;
const context = canvas.getContext('2d');
const image = context.createImageData(width, height);
let shade, gpu;
let tick = 0;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let busy = false;
let failed = false;

function drawCPU(t) {
  const pixels = image.data;
  let i = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = shade(x, y, t);
      pixels[i++] = rgb >>> 16;
      pixels[i++] = (rgb >>> 8) & 255;
      pixels[i++] = rgb & 255;
      pixels[i++] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

function controls() {
  play.disabled = busy;
  play.textContent = playing ? 'Pause' : 'Play';
  solo.disabled = run.disabled = busy || !gpu;
  solo.textContent = el('reference').hidden ? 'Show both' : 'WebGPU only';
  el('candidate').hidden = !gpu;
}

function fallback(error) {
  if (failed) return;
  failed = true;
  gpu = null;
  el('reference').hidden = false;
  status.textContent = 'Blood Wasm only · ' + error.message;
  if (busy) result.textContent = 'Comparison interrupted.';
  drawCPU(tick);
  controls();
}

function render() {
  if (!el('reference').hidden) drawCPU(tick);
  try { gpu?.draw(tick); } catch (error) { fallback(error); }
  el('frame').textContent = 't = ' + tick;
}

function animate() {
  if (playing && !busy) {
    tick++;
    render();
  }
  requestAnimationFrame(animate);
}

play.onclick = () => {
  playing = !playing;
  controls();
};
solo.onclick = () => {
  el('reference').hidden = !el('reference').hidden;
  controls();
  render();
};

function median(samples) {
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(2) + ' ms / frame';
}

run.onclick = async () => {
  busy = true;
  el('reference').hidden = false;
  controls();
  result.textContent = 'Checking pixels and measuring frames…';
  el('cpuTime').textContent = el('gpuTime').textContent = 'Measuring…';
  try {
    let differences = 0;
    const ticks = [0, 7, 600];
    for (const t of ticks) {
      drawCPU(t);
      const pixels = await gpu.read(t);
      for (let i = 0; i < image.data.length; i += 4) {
        for (let j = i; j < i + 4; j++) {
          if (pixels[j] !== image.data[j]) {
            differences++;
            break;
          }
        }
      }
    }
    if (differences) throw Error(differences + ' pixels differed from Blood');
    const cpuTimes = [], gpuTimes = [];
    for (let i = -3; i < 21; i++) {
      const t = Math.max(i, 0);
      const start = performance.now();
      drawCPU(t);
      const middle = performance.now();
      gpu.draw(t);
      await gpu.done();
      if (!gpu) return;
      if (i >= 0) {
        cpuTimes.push(middle - start);
        gpuTimes.push(performance.now() - middle);
      }
    }
    el('cpuTime').textContent = median(cpuTimes);
    el('gpuTime').textContent = median(gpuTimes);
    result.textContent = 'Exact match · ' + width * height * ticks.length + ' pixels · 21 timed frames per renderer';
  } catch (error) {
    fallback(error);
  } finally {
    if (!gpu) el('cpuTime').textContent = 'Reference';
    busy = false;
    controls();
    render();
  }
};

try {
  const {instance} = await WebAssembly.instantiateStreaming(fetch('/apps/blood-prototype/reef.wasm'), {});
  instance.exports.__wasm_call_ctors?.();
  shade = instance.exports.shade;
  render();
  controls();
  animate();
  status.textContent = 'Blood Wasm ready · checking WebGPU…';
  try {
    const renderer = await openGPU(el('gpu'), fallback);
    if (!failed) {
      gpu = renderer;
      status.textContent = gpu.label;
      controls();
      render();
    }
  } catch (error) { fallback(error); }
} catch (error) {
  status.textContent = 'Blood Wasm unavailable. Reload to retry. ' + error.message;
}
