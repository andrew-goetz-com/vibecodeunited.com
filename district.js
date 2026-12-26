import {geometry,stations} from './dock.js';
import {createRenderer} from './gpu.js';

const clamp = (lo,x,hi) => Math.max(lo,Math.min(x,hi));
const keys = new Set(['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown']);

export function walkable(x,z) {
  return z >= -3.85 && z <= 6.3 && Math.hypot(x,z-1)<7.45 &&
    Math.hypot(Math.abs(x)-4.8,z+.65)>1.33 &&
    Math.hypot(Math.abs(x)-6.38,z+2.34)>1.28 &&
    Math.hypot(Math.abs(x)-7.67,z-2.68)>1.3;
}

export async function createDistrict(canvas,pins,{choose,near,blocked,failed,glide,openPost}) {
  if (!navigator.gpu) throw Error('No WebGPU');
  let lost = false;
  const gpu = await createRenderer(canvas,await geometry(),() => {
    lost=true;
    stop();
    failed();
  });
  const frame = new Float32Array(52);
  const pressed = new Set();
  let x=0, z=4.8, yaw=0, time=0, flash=0, intro=1;
  let width, height, current, target, tick, previous, active=false, motion;
  const vista = canvas.parentElement;
  const messengers = Array.from({length:4},() => {
    const button = document.createElement('button');
    button.className = 'courier';
    button.hidden = true;
    vista.append(button);
    return button;
  });

  function resize() {
    if (!active || !canvas.clientWidth || !canvas.clientHeight) return;
    width=canvas.clientWidth;
    height=canvas.clientHeight;
    gpu.resize(width,height);
    render();
  }
  function render() {
    if (!active || !width || lost) return;
    const aspect=width/height;
    const pitch=.166;
    const c=Math.cos(pitch), s=Math.sin(pitch);
    const distance=7.2+intro*2.1+Math.max(0,1.25-aspect)*4;
    const zoom=Math.min(1.78,1.32+aspect*.39);
    const camX=x*.84, camY=3.96+intro*2.15+Math.max(0,1.25-aspect)*1.44, camZ=z+distance;
    frame.set([camX,camY,camZ,aspect,x,z,yaw,time,c,s,zoom,flash]);
    messengers.forEach((button,i) => {
      if (button.hidden) return;
      const side=i%2 ? 1:-1;
      const angle=time*.43+i*2.45;
      const u=side*(i<2 ? 2.58+.51*Math.cos(angle) : 4.91+.64*Math.sin(angle));
      const w=(i<2 ? -.62:2.89)+.67*Math.sin(angle);
      const turn=side*(.56+.77*Math.sin(angle));
      frame.set([u,w,turn,frame[i+12]],36+4*i);
      const d=(camZ-w)*c+(camY-.75)*s;
      const px=width/2+(u-camX)*height*zoom/(2*d);
      const py=height/2-((.75-camY)*c+(camZ-w)*s)*height*zoom/(2*d);
      button.style.transform='translate('+px+'px,'+py+'px) translate(-50%,-50%)';
      button.style.height=clamp(43,height*zoom*.61/d,133)+'px';
      button.style.visibility=d<1 || px<15 || px>width-15 || py>height*.83 ? 'hidden':'visible';
    });
    gpu.draw(frame);
    vista.style.backgroundPosition=(50+camX*.85)+'% center';
    for (const pin of pins) {
      const key=pin.dataset.panel;
      const [u,v,w]=stations[key];
      const d=(camZ-w)*c-(v-camY)*s;
      const left=width/2+(u-camX)*height*zoom/(2*d);
      const top=height/2-((v-camY)*c+(camZ-w)*s)*height*zoom/(2*d);
      const edge=key==='workbench' ? 78 : 59;
      pin.style.left=clamp(edge,left,width-edge)+'px';
      pin.style.top=clamp(height>530 ? 128 : 91,top-25,height*.7)+'px';
      pin.classList.toggle('near',key===current);
    }
  }
  function approach(dx,dz,step) {
    const length=Math.hypot(dx,dz);
    if (length<.04) { target=null; return; }
    const velocity=Math.min(step,length)/length;
    const oldX=x,oldZ=z;
    if (walkable(x+dx*velocity,z)) x+=dx*velocity;
    if (walkable(x,z+dz*velocity)) z+=dz*velocity;
    if (oldX===x && oldZ===z) target=null;
    else { yaw=Math.atan2(dx,-dz); glide(x/8); }
  }
  function update(now) {
    tick=0;
    if (!active || lost) return;
    const dt=Math.min(.05,(now-previous)/1000 || 0);
    previous=now;
    if (motion) {
      time+=dt;
      flash=Math.max(0,flash-dt*.65);
      intro=Math.max(0,intro-dt*.95);
    }
    if (blocked()) stop();
    const held=(a,b) => Number(pressed.has(a)||pressed.has(b));
    if (pressed.size) approach(held('d','arrowright')-held('a','arrowleft'),held('s','arrowdown')-held('w','arrowup'),dt*4.35);
    else if (target) approach(target[0]-x,target[1]-z,dt*4.35);
    const closest=Object.keys(stations).find(key => {
      const [px,,pz]=stations[key];
      return Math.hypot(px-x,pz-z)<(key==='activity'?3.35:2.45);
    });
    if (current!==closest) { current=closest; near(current); }
    render();
    if (motion || pressed.size || target) schedule();
  }
  function schedule() {
    if (!tick && active && !lost) tick=requestAnimationFrame(update);
  }
  function stop() {
    pressed.clear();
    target=null;
  }
  canvas.addEventListener('pointerdown',e => {
    if (e.button!==0 || blocked()) return;
    const [cx,cy,cz,,,,,,c,s,zoom]=frame;
    const a=(1-2*e.clientY/height)/zoom;
    const d=cy/(s-a*c);
    if (d<=0 || !Number.isFinite(d)) return;
    target=[cx+(2*e.clientX-width)*d/(height*zoom),cz-d*(c+a*s)];
    schedule();
  });
  window.addEventListener('blur',stop);
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || !active || lost || blocked() || e.ctrlKey || e.metaKey || e.altKey) return;
    const key=e.key.toLowerCase();
    if (key==='e' && current && !e.repeat) choose(current);
    if (key==='r') { stop(); x=0; z=4.8; yaw=0; schedule(); }
    if (keys.has(key)) {
      e.preventDefault();
      pressed.add(key);
      target=null;
      schedule();
    }
  });
  window.addEventListener('keyup',e => pressed.delete(e.key.toLowerCase()));
  new ResizeObserver(resize).observe(canvas);

  return {
    run(visible,animate) {
      active=visible;
      motion=animate;
      if (!motion) intro=flash=0;
      stop();
      cancelAnimationFrame(tick);
      tick=0;
      if (!active || lost) return;
      previous=performance.now();
      if (canvas.clientWidth!==width || canvas.clientHeight!==height) resize();
      schedule();
    },
    signals(events) {
      frame.fill(0,12);
      events.slice(0,24).forEach((e,i) => {frame[i+12]=e.kind==='agent'?1:2;});
      messengers.forEach((button,i) => {
        const post = events[i];
        button.hidden = !post;
        const name = post ? (post.author || 'Anonymous')+' · '+(post.kind==='agent'?'Agent':'Human') : '';
        button.setAttribute('aria-label', post ? 'Read recent post by '+name+' — '+post.title : '');
        button.dataset.name = name;
        button.onclick = post ? () => openPost(post) : null;
      });
      schedule();
    },
    pulse() { if(motion) flash=1; }
  };
}
