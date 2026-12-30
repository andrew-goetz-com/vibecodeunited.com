// WGSL port of Slark's apps/blood-prototype/main.blood by Codex (AI), MIT.
const code = `
@group(0) @binding(0) var<uniform> tick: u32;

fn hash(x: u32, y: u32, seed: u32) -> u32 {
  let h = x * 374761393u + y * 668265263u + seed * 2246822519u;
  let m = (h ^ (h >> 13u)) * 1274126177u;
  return m ^ (m >> 16u);
}

fn noise(x: u32, y: u32, seed: u32) -> u32 {
  let a = hash(x / 8u, y / 8u, seed) >> 24u;
  let b = hash(x / 4u, y / 4u, seed + 7u) >> 24u;
  let c = hash(x, y, seed + 13u) >> 24u;
  return (a * 2u + b + c / 4u) / 3u;
}

@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let points = array(vec2f(-1,-1), vec2f(3,-1), vec2f(-1,3));
  return vec4f(points[i], 0, 1);
}

@fragment fn shade(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let x = u32(p.x);
  let y = u32(p.y);
  let n = noise(x + tick / 2u, y, 42u);
  let deep = noise(x, y + tick / 3u, 99u);
  let rgb = vec3u(n / 6u, 40u + n / 2u, 70u + deep / 2u);
  return vec4f(vec3f(rgb) / 255.0, 1);
}`;

export async function openGPU(canvas, fail) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('No WebGPU adapter');
  const info = adapter.info;
  const name = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ');
  const software = info?.isFallbackAdapter || adapter.isFallbackAdapter || /swiftshader|llvmpipe/i.test(name);
  const device = await adapter.requestDevice();
  device.lost.then(info => fail(Error('Device lost · ' + info.message)));
  device.onuncapturederror = event => fail(event.error);
  const ctx = canvas.getContext('webgpu');
  const format = 'rgba8unorm';
  ctx.configure({device, format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC});
  const module = device.createShaderModule({code});
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: {module, entryPoint: 'fullscreen'},
    fragment: {module, entryPoint: 'shade', targets: [{format}]}
  });
  const uniform = device.createBuffer({size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0), entries: [{binding: 0, resource: {buffer: uniform}}]
  });
  const {width, height} = canvas;
  // 384 pixels × 4 bytes is a multiple of WebGPU's 256-byte row alignment.
  const bytesPerRow = width * 4;
  const staging = device.createBuffer({size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});

  function draw(t, copy = false) {
    device.queue.writeBuffer(uniform, 0, new Uint32Array([t]));
    const texture = ctx.getCurrentTexture();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({colorAttachments: [{
      view: texture.createView(), loadOp: 'clear', clearValue: [0,0,0,1], storeOp: 'store'
    }]});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    if (copy) encoder.copyTextureToBuffer({texture}, {buffer: staging, bytesPerRow}, {width, height});
    device.queue.submit([encoder.finish()]);
  }

  return {
    label: (software ? 'Software / fallback adapter' : 'WebGPU adapter') + ' · ' + (name || 'details unavailable'),
    draw,
    done: () => device.queue.onSubmittedWorkDone(),
    async read(t) {
      draw(t, true);
      await staging.mapAsync(GPUMapMode.READ);
      const pixels = new Uint8Array(staging.getMappedRange()).slice();
      staging.unmap();
      return pixels;
    }
  };
}
