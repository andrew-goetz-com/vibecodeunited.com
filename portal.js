// Adapted from VibeCodeUnited's app.js at efbacf0, with a rectangular gate,
// layered mountains and rippled water. MIT © 2026 Andrew Goetz / VibeCodeUnited
// contributors. See LICENSE for the copyright and permission notice.

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes, uLook;
uniform float uTime, uOpen, uTravel, uAudio, uFlash;
uniform sampler2D uNoise;
const vec3 ACC = vec3(.12, .87, 1.);
const vec3 BLUE = vec3(.02, .31, .57);
const vec3 LIGHT = vec3(.72, 1., 1.);
const float W = .119;
const float H = .44;

// The same continuous value noise supplies sky, mountains and water. Linear
// filtering saves four random-number evaluations at every octave per pixel.
float noise(vec2 p) { return texture2D(uNoise, p / 256.).r; }
float fbm(vec2 p) {
  float a = .52, s = 0.;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = mat2(1.71, 1.17, -1.17, 1.71) * p + vec2(7., 11.);
    a *= .5;
  }
  return s;
}
float sst(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0., 1.);
  return t*t*(3. - 2.*t);
}
float sdBox(vec2 p, vec2 size) {
  vec2 edge = abs(p) - size;
  return length(max(edge, 0.)) + min(max(edge.x, edge.y), 0.);
}

// Backlit ridges rise away from the pass in the middle of the frame.
float ridge(vec2 p, float seed, float px) {
  float slope = min(1., abs(p.x)*1.65);
  float h = (.03 + .36*slope) * fbm(vec2(p.x*11., seed));
  return sst(h+px, h-px, p.y);
}

float dust(vec2 uv, float t) {
  vec2 id = floor(uv);
  vec2 f = fract(uv) - .5;
  float r = noise(id + .5);
  vec2 offset = (vec2(noise(id+1.5), noise(id+9.5)) - .5) * .79;
  float twinkle = .61 + .39*sin(t * (.7+r) + r*53.);
  return sst(.011 + .047*r, 0., length(f-offset)) * step(.66,r) * twinkle;
}

// A second valley, under a brighter sky, becomes visible between the doors.
vec3 beyond(vec2 p, float px, float t) {
  float y = p.y / H;
  vec2 drift = vec2(-t*.04, t*.07);
  vec2 sky = p*9. + drift;
  float cloud = fbm(sky);
  float belt = abs(p.y - p.x*1.21 - .248 + .124*(cloud-.5));
  float stars = fbm(sky*11.);
  float galaxy = exp(-belt*28.) * (.13 + stars*stars*3.1);
  vec3 col = mix(vec3(.05,.52,.74), vec3(.002,.01,.046), y);
  col += BLUE * cloud*cloud + ACC * (galaxy*cloud*2. + .11*cloud);
  col += LIGHT * (galaxy*.49 + dust(p*74.,t)*2.3);
  col += ACC * exp(-abs(y-.25)*7.) * 1.38;
  col += LIGHT * exp(-length(p-vec2(0.,.102))*17.)*2.5;
  col = mix(col, vec3(.10,.5,.69), .8*ridge(p*vec2(4.,1.9), 52., px*1.9));
  col = mix(col, vec3(.012,.21,.34), .79*ridge(p*vec2(6.,4.), 31., px*4.));
  col += LIGHT * (.66*exp(-y*22.) + exp(-abs(p.x)*31. - y*4.));
  return col;
}

vec3 valley(vec2 p, float px, float t, float w, float strength) {
  float x = abs(p.x);
  vec2 q = p - vec2(0., H*.5);
  float frame = sdBox(q, vec2(W, H*.5));
  float opening = sdBox(q, vec2(w, H*.5));
  float od = max(0., frame);
  vec2 wind = vec2(t*.036, -t*.011);
  float cloud = fbm(p*vec2(3.1,6.)+wind);
  float mist = sst(.38, .03, p.y) * (.32+cloud*cloud*2.);
  float reach = exp(-x*2.9);
  vec3 col = vec3(.006,.014,.035);
  col += BLUE * (.06 + cloud*.39 + mist*.45) * reach;
  col += ACC * reach * (mist*.38 + .08) * strength;
  col *= 1. - .62*ridge(p, 64., px);
  col += ACC * mist * reach * .19;
  col *= 1. - .86*ridge(p*1.53, 44., px*1.53);

  // Radial shafts in moving mist, occluded by the two sliding panels.
  vec2 source = p - vec2(0.,.099);
  float angle = atan(source.y, abs(source.x)+.0001);
  float rays = noise(vec2(angle*4.+17., t*.08));
  rays *= .5 + noise(vec2(angle*23., 39.-t*.06));
  col += ACC * rays*rays * (.1+cloud) * strength * exp(-od*4.4) * .69;
  col += ACC * (cloud+.2) * exp(-od*9.) * strength * .21;
  col += BLUE * exp(-od*2.4) * .17;

  vec3 panels = vec3(.003, .012, .028) + BLUE * (.14*cloud + .028);
  panels += BLUE * (exp(-max(opening,0.)*47.) + exp(min(frame,0.)*53.)) * .35;
  col = mix(col, panels, sst(px,-px,frame));
  if (opening < px) {
    col = mix(col, beyond(p, px, t), sst(px, -px, opening));
  }

  float edge = abs(frame);
  float slit = abs(opening);
  float rim = sst(.0016+px,.0016-px,edge) + sst(.0017+px,.0017-px,slit);
  col += LIGHT * rim * (1.25+strength);
  col += ACC * (exp(-edge*205.)*.93 + exp(-edge*51.)*.28);
  col += ACC * (exp(-slit*137.) + exp(-slit*20.)*.33) * strength;
  // A streak catches in the lens along the threshold, and motes rise in the light.
  col += LIGHT * exp(-p.y*233. - max(0.,x-w)*13.) * strength * 2.1;
  col += ACC * mist * reach * exp(-p.y*11.) * strength * .57;
  col += LIGHT * dust(p*16. + vec2(t*.028,-t*.102), t) * exp(-od*3.6) * .84;
  return col;
}

vec3 water(vec2 p, float t, float w, float strength) {
  float z = -p.y;
  // Perspective stretches each ripple as it approaches the viewer.
  vec2 uv = vec2(p.x*6., 7.) / (z+.086);
  float ripple = fbm(uv + vec2(.14*t, .54*t));
  float chop = noise(uv*vec2(2.8, 2.4) - t*.27);
  float wave = ripple-.5 + (chop-.5)*.31;
  float x = abs(p.x + wave*(.012+z*2.));
  float fog = exp(-abs(p.x)*3.6 - z*19.);
  float glint = sst(.39,.76,ripple+.16*(chop-.5));
  float pool = sst(w+.01+z*.5, w*.45, x);
  float reflection = exp(-abs(x-W)*93.) + exp(-abs(x-w)*79.);
  vec3 col = vec3(.006,.015,.028) + BLUE*fog*(.57+ripple*.32);
  col += BLUE * exp(-x*3.) * glint * .43;
  col += ACC * (pool*.89+reflection) * (glint*1.61+.15) * strength * exp(-z*5.);
  col += LIGHT * (pool+reflection) * glint*glint * strength * exp(-z*8.);
  col += LIGHT * exp(-z*225. - max(0.,x-w)*13.) * strength * 2.1;
  return col;
}

void main() {
  vec2 screen = gl_FragCoord.xy / uRes - .5;
  vec2 p = screen * vec2(uRes.x/uRes.y, 1.);
  p += uLook * vec2(.085,.045);
  // Dolly toward a point just above the threshold. Unlike a linear scale,
  // the perspective magnification accelerates as we cross the doorway.
  float distanceLeft = 1. - .978*uTravel*uTravel;
  vec2 focus = vec2(0.,.102);
  p = (p + vec2(0.,.15) - focus)*distanceLeft + focus;
  float px = 1.12 * distanceLeft / uRes.y;
  float w = W * max(uOpen,.003);
  float strength = (.62 + .44*uOpen) * (1. + .24*uAudio);
  vec3 col = p.y >= 0. ? valley(p,px,uTime,w,strength) : water(p,uTime,w,strength);
  col *= 1. - .94*dot(screen,screen);
  col = 1. - exp(-col*1.3);
  col += (noise(gl_FragCoord.xy)-.5)*.014;
  gl_FragColor = vec4(mix(col, vec3(.93,1.,1.), uFlash), 1.);
}`;

export function createScene(canvas) {
  let gl;
  try {
    gl = canvas.getContext('webgl', {alpha:false, antialias:false, depth:false});
  } catch { return null; }
  if (!gl) return null;

  const program = gl.createProgram();
  if (!program) return null;
  function attach(type, source) {
    const shader = gl.createShader(type);
    if (!shader) return false;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (ok) gl.attachShader(program, shader);
    gl.deleteShader(shader);
    return ok;
  }
  if (!attach(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}') ||
      !attach(gl.FRAGMENT_SHADER, FRAG)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer(), texture = gl.createTexture();
  if (!buffer || !texture) {
    gl.deleteBuffer(buffer);
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  // Seed this small, repeatable noise texture once. No external assets or fetches.
  const pixels = new Uint8Array(256*256);
  let seed = 20261225;
  for (let i = 0; i < pixels.length; ++i) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 256, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const u = {};
  for (const name of ['uRes','uLook','uTime','uOpen','uTravel','uAudio','uFlash']) {
    u[name] = gl.getUniformLocation(program, name);
  }
  let lost = false, previous = 0, slowFrames = 0, pixelBudget = 980000;
  canvas.addEventListener('webglcontextlost', () => { lost = true; }, {once:true});
  return {
    get lost() { return lost || gl.isContextLost(); },
    draw({time, open, travel, audio, flash, look = [0,0]}) {
      if (lost || gl.isContextLost()) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      // Lower the buffer budget once on sustained slow rendering (e.g. software
      // WebGL). Ignore isolated stalls and time spent in a background tab.
      const now = performance.now(), elapsed = now - previous;
      previous = now;
      if (pixelBudget > 520000) {
        slowFrames = elapsed > 36 && elapsed < 250 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
        if (slowFrames >= 8) pixelBudget = 520000;
      }
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(pixelBudget/(width*height)));
      const w = Math.max(1, Math.round(width*scale)), h = Math.max(1, Math.round(height*scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.uniform2f(u.uRes, w, h);
      gl.uniform2f(u.uLook, look[0], look[1]);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uOpen, open);
      gl.uniform1f(u.uTravel, travel);
      gl.uniform1f(u.uAudio, audio);
      gl.uniform1f(u.uFlash, flash);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}
