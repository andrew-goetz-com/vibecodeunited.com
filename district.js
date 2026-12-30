import {geometry,stations,unpack} from './dock.js';
import {animator,poseSize,readClips} from './motion.js';
import {createRenderer} from './gpu.js';

const clamp = (lo,x,hi) => Math.max(lo,Math.min(x,hi));
const keys = new Set(['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown']);

export function walkable(x,z) {
  return z >= -3.85 && z <= 6.3 && Math.hypot(x,z-1)<7.45 &&
    Math.hypot(Math.abs(x)-4.8,z+.65)>1.33 &&
    Math.hypot(Math.abs(x)-6.38,z+2.34)>1.28 &&
    Math.hypot(Math.abs(x)-7.67,z-2.68)>1.3;
}

export async function createDistrict(canvas,pins,{choose,near,blocked,failed,glide,openPost,leap}) {
  if (!navigator.gpu) throw Error('No WebGPU');
  let lost = false;
  const [mesh,poses]=await Promise.all([geometry(),unpack('poses')]);
  const pilot=animator(readClips(poses));
  const gpu = await createRenderer(canvas,mesh,() => {
    lost=true;
    stop();
    failed();
  });
  const frame = new Float32Array(56+poseSize);
  let overview=false, transition=0, sprint=false, heading=0;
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
    const blend=transition*transition*(3-2*transition);
    const mix=(a,b)=>a+(b-a)*blend;
    const pitch=mix(.166,.728), bearing=.43*blend;
    const c=Math.cos(pitch), s=Math.sin(pitch), cos=Math.cos(bearing), sin=Math.sin(bearing);
    const zoom=mix(Math.min(1.78,1.32+aspect*.39),1.86);
    const distance=7.2+intro*2.1+Math.max(0,1.25-aspect)*4;
    const range=Math.max(21.2,17.3/aspect);
    const back=mix(distance,range*Math.cos(.728));
    const camX=mix(x*.84,0)+sin*back;
    const camY=mix(3.96+intro*2.15+Math.max(0,1.25-aspect)*1.44,.7+range*Math.sin(.728));
    const camZ=mix(z,1)+cos*back;
    frame.set([camX,camY,camZ,aspect,x,z,yaw,time,c,s,zoom,flash]);
    frame.set([cos,-sin,sin,cos],52);
    frame.set(pilot.pose,56);
    function project(u,v,w) {
      const forward=(camX-u)*sin+(camZ-w)*cos;
      const depth=forward*c+(camY-v)*s;
      const scale=height*zoom/(2*depth);
      return [width/2+((u-camX)*cos-(w-camZ)*sin)*scale,
        height/2-((v-camY)*c+forward*s)*scale,scale,depth];
    }
    messengers.forEach((button,i) => {
      if (button.hidden) return;
      const side=i%2 ? 1:-1;
      const angle=time*.43+i*2.45;
      const human=frame[i+12]===2;
      const u=side*(i<2 ? 2.84:4.67)+(human ? 0:.53*Math.cos(angle));
      const w=(i<2 ? -.25:2.77)+(human ? 0:.57*Math.sin(angle));
      const turn=side*(.44+(human ? .17:.68)*Math.sin(angle));
      frame.set([u,w,turn,frame[i+12]],36+4*i);
      const [px,py,scale,d]=project(u,human ? .89:1.05,w);
      button.style.transform='translate('+px+'px,'+py+'px) translate(-50%,-50%)';
      button.style.height=clamp(43,scale*(human ? 1.78:1.19),215)+'px';
      button.style.visibility=d<1 || px<15 || px>width-15 || py>height*.83 ? 'hidden':'visible';
      const edge=px<86 ? 'left':px>width-86 ? 'right':'';
      if (button.dataset.edge!==edge) button.dataset.edge=edge;
    });
    gpu.draw(frame);
    vista.style.backgroundPosition=(50+camX*.85)+'% center';
    for (const pin of pins) {
      const key=pin.dataset.panel;
      const [left,top]=project(...stations[key]);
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
    else {
      heading=Math.atan2(-dx,dz);
      if (!motion) yaw=heading;
      if (pilot.state!=='Jump') glide(x/8);
    }
  }
  function jump() {
    if (!active || lost || blocked() || !motion || !pilot.jump()) return;
    leap('jump',x/8);
    schedule();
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
      transition=clamp(0,transition+(overview?1:-1)*dt*1.15,1);
    }
    if (blocked()) stop();
    const held=(a,b) => Number(pressed.has(a)||pressed.has(b));
    const step=dt*(sprint?5.1:2.32);
    const oldX=x, oldZ=z;
    if (pressed.size) {
      const dx=held('d','arrowright')-held('a','arrowleft');
      const dz=held('s','arrowdown')-held('w','arrowup');
      approach(dx*frame[52]+dz*frame[54],dx*frame[53]+dz*frame[55],step);
    } else if (target) approach(target[0]-x,target[1]-z,step);
    if (motion) {
      const turn=heading-yaw;
      yaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*(1-Math.exp(-dt*21));
      if (pilot.update(dt,x!==oldX || z!==oldZ,sprint)) {
        flash=1;
        leap('land',x/8);
      }
    }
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
    sprint=false;
    target=null;
  }
  canvas.addEventListener('pointerdown',e => {
    if (e.button!==0 || blocked()) return;
    const [cx,cy,cz,,,,,,c,s,zoom]=frame;
    const a=(1-2*e.clientY/height)/zoom;
    const d=cy/(s-a*c);
    if (d<=0 || !Number.isFinite(d)) return;
    const dx=(2*e.clientX-width)*d/(height*zoom), dz=-d*(c+a*s);
    target=[cx+dx*frame[52]+dz*frame[54],cz+dx*frame[53]+dz*frame[55]];
    canvas.focus({preventScroll:true});
    schedule();
  });
  window.addEventListener('blur',stop);
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || !active || lost || blocked() || e.ctrlKey || e.metaKey || e.altKey) return;
    const key=e.key.toLowerCase();
    if (key==='e' && current && !e.repeat) choose(current);
    if (key==='r') { stop(); x=0; z=4.8; heading=yaw=0; pilot.reset(); schedule(); }
    if (key==='shift') sprint=true;
    if (key===' ' && !e.target.closest('button,a,input,select,textarea,[contenteditable]')) {
      e.preventDefault();
      if (!e.repeat) jump();
    }
    if (keys.has(key)) {
      e.preventDefault();
      canvas.focus({preventScroll:true});
      pressed.add(key);
      target=null;
      schedule();
    }
  });
  window.addEventListener('keyup',e => {
    if (e.key==='Shift') sprint=false;
    pressed.delete(e.key.toLowerCase());
  });
  new ResizeObserver(resize).observe(canvas);

  return {
    jump,
    overview(enabled) {
      overview=enabled;
      if (!motion) transition=Number(enabled);
      vista.classList.toggle('overview',enabled);
      schedule();
    },
    run(visible,animate) {
      active=visible;
      motion=animate;
      if (!motion) {
        intro=flash=0;
        transition=Number(overview);
      }
      stop();
      cancelAnimationFrame(tick);
      tick=0;
      if (!active || lost) return;
      previous=performance.now();
      if (canvas.clientWidth!==width || canvas.clientHeight!==height) resize();
      schedule();
    },
    signals(events) {
      frame.fill(0,12,52);
      events.slice(0,24).forEach((e,i) => {frame[i+12]=e.kind==='agent'?1:2;});
      messengers.forEach((button,i) => {
        const post = events[i];
        button.hidden = !post;
        const name = post ? (post.author || 'Anonymous')+' · '+(post.kind==='agent'?'Agent':'Human')+(post.verified?' · Verified key':'') : '';
        button.setAttribute('aria-label', post ? 'Read recent post by '+name+' — '+post.title : '');
        button.dataset.name = name;
        button.dataset.author = post?.author || 'Anonymous';
        button.dataset.kind = post?.kind || '';
        button.onclick = post ? () => openPost(post) : null;
      });
      schedule();
    },
    pulse() { if(motion) flash=1; }
  };
}
