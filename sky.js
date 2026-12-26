// One coordinate space for landmarks, paths and the panorama, even when cropped.
// Scenery continues between updates. Only real events launch the colored pulses.
const W = 1672, H = 941, TAU = Math.PI * 2;
const {sin,cos} = Math;
const gates = {lab:[166,363,'#d5aaff'], forum:[828,305,'#58fff7'], yard:[1511,366,'#ffbe67']};
const waterfalls = [
  [599,437,23,163,-5],[698,601,21,192,-1],[951,490,34,193,9],
  [245,529,13,110,-7],[1361,520,14,135,-12],[1507,543,16,77,-2]
];

export function createSky(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return {available:false,run(){},pulse(){}};
  const pulses = new Map();
  const stars = Array.from({length:150}, () => [Math.random()*W,Math.random()**1.6*246, Math.random()]);
  const spray = Array.from({length:55}, () => [Math.random(), Math.random(),Math.random()]);
  let raf, last = 0, t = 0, running = false;
  function resize() {
    const scale = Math.min(1.3, devicePixelRatio * canvas.clientWidth/W);
    canvas.width = Math.round(W*scale);
    canvas.height = Math.round(H*scale);
    ctx.setTransform(scale,0,0,scale,0,0);
  }
  resize();
  window.addEventListener('resize',resize);
  function halo(x,y,r,color,opacity) {
    ctx.globalAlpha = opacity;
    const g = ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);
    g.addColorStop(1,'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  function stroke(x,y,dx,dy,color,width,opacity) {
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.moveTo(x,y);
    ctx.lineTo(x+dx,y+dy);
    ctx.stroke();
  }
  function skyLights() {
    ctx.fillStyle = '#cbfcff';
    for (const [x,y,a] of stars) {
      ctx.globalAlpha = (.45 + .42*sin(t*(1+3*a)+x))*(1-y/250);
      ctx.fillRect(x,y,1.7*a+.4,1.7*a+.4);
    }
    // Curtains of light moving at different depths above the city.
    for (let i=0; i<220; i++) {
      const u = i/220;
      const x = 385+u*840;
      const y = 190-103*u+14*sin(12*u+.45*t)+7*sin(27*u-.53*t);
      const h = 78+41*sin(15*u+t*.47);
      const g = ctx.createLinearGradient(x,y-h,x,y+12);
      g.addColorStop(0,'transparent');
      g.addColorStop(.76,'#16fbd9');
      g.addColorStop(1,'transparent');
      stroke(x,y+12,sin(12*u+t*.36)*24,-h-12,g,8,.045*sin(Math.PI*u)**2);
    }
    const s = (t+4)%17;
    if (s < 1.65) {
      for(let j=0;j<16;j++) {
        const dt = s-j*.016;
        stroke(1240-490*dt,35+152*dt,9,-2.8,'#afffff',1.6,(1-j/16)*sin(Math.PI*s/1.65));
      }
    }
  }
  function water() {
    for (const [x,y,w,h,lean] of waterfalls) {
      ctx.strokeStyle='#94efff';
      for(const [a,b,c] of spray) {
        const d = (a+t*(.67+b*.4))%1;
        const depth = .24*d+.76*d*d;
        const sx = x+(c-.5)*w*(.72+depth*.6)+lean*depth;
        const sy = y+h*depth;
        stroke(sx,sy,lean*(.02+d*.07),4+d*22,'#8fe9ff',.5+1.4*b,(.16+.23*c)*(1-d));
      }
      halo(x+lean,y+h*.82,w*2.2,'#53dfff',.12+.05*sin(t*2.1+x));
    }
    for(let i=0;i<20;i++) {
      const x = (113*i+t*(3+i%7))%1950-130;
      const y = 610+56*sin(i*23+t*.23)+i%4*35;
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(1,.26);
      halo(0,0,145,'#9ad8fa',.115);
      ctx.restore();
    }
  }
  function gateway() {
    const [x,y] = gates.forum;
    halo(x,y,110,'#16ffff',.16+.09*sin(1.5*t));
    for(let j=0;j<3;j++) {
      const r = (t/5+j/3)%1;
      ctx.globalAlpha = .44*sin(Math.PI*r);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#51efff';
      ctx.beginPath();
      ctx.arc(x,y,65+12*r,t+j*2.1,t+j*2.1+1.5);
      ctx.stroke();
    }
    for (let j=0;j<48;j++) {
      const a = j*5.38+.28*t;
      const r = 71+12*cos(j*8+t*.84);
      const cx = x+cos(a)*r, cy = y+sin(a)*r;
      halo(cx,cy,3+j%5,'#a8ffff',.45+.44*sin(j+2*t));
    }
    for (const [x,y,color] of Object.values(gates)) {
      halo(x,y,20,color,.37+.31*sin(2.3*t+x));
    }
  }

  // Perspective flight. Bank a small faceted glider into the turn, in camera space.
  function ship(x,y,z,direction,bank) {
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(direction/z,1/z);
    ctx.rotate(bank);
    for(let i=0;i<2;i++) {
      const offset = i ? 3 : -3;
      const trail = ctx.createLinearGradient(-83,0,-14,0);
      trail.addColorStop(0,'transparent');
      trail.addColorStop(1,'#93ffff');
      stroke(-83,offset,72,0,trail,1.6,.87);
      halo(-12,offset,9,'#27f6ff',.86);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    function face(color,...points) {
      ctx.beginPath();
      for (const [a,b] of points) ctx.lineTo(a,b);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    face('#102036',[-16,-1],[0,-6],[20,0],[0,6],[-14,4]);
    face('#bddde7',[-12,-2],[-20,-10],[7,-3],[19,0]);
    face('#44738c',[-12,1],[-19,11],[6,3],[19,0]);
    face('#16273e',[-8,-2],[5,-3],[11,0],[-5,2]);
    face('#ffca86',[-6,-3],[4,-4],[7,-2]);
    ctx.restore();
  }
  function flights() {
    const orbit = t*.095+.63;
    const z = 1.42+.68*sin(orbit);
    const heading = sin(orbit)*1.42+.68 > 0 ? -1 : 1;
    ship(827+1080*cos(orbit)/z,477+151/z+40*sin(orbit*3),z*.82,heading,.13*cos(orbit*2));
    const u = (t*.032+.22)%1;
    ship(-75+1840*u,282-132*sin(Math.PI*u)+24*sin(TAU*u),1.8+.5*cos(7*u),1,-.23*cos(Math.PI*u));
    for(let j=0;j<2;j++) {
      const p = (t*.07+j*.5)%1;
      const b = 1-p;
      ship(828-705*p,306*b+427*p-216*b*p,5-3.4*p,-1,.13-.32*p);
    }
  }
  function signals() {
    for(const [key,start] of pulses) {
      const age = t-start;
      if(age>2.7) { pulses.delete(key); continue; }
      const [x,y,color] = gates[key];
      const r = Math.min(1,age/1.8);
      const source = key === 'forum' ? [828,460] : gates.forum;
      const point = u => [source[0]+(x-source[0])*u, source[1]+(y-source[1])*u-(key==='forum'?0:130)*sin(u*Math.PI)];
      for(let j=0;j<32;j++) {
        const u = r-.007*j;
        if (u<0) break;
        halo(...point(u),j===0?20:4,color,(1-j/32)*Math.min(1,2.7-age));
      }
      if(age>1.7) {
        ctx.beginPath();
        ctx.arc(x,y,10+(age-1.7)*100,0,TAU);
        ctx.globalAlpha=2.7-age;
        ctx.lineWidth=2;
        ctx.strokeStyle=color;
        ctx.stroke();
      }
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now-last<32) return;
    t+=Math.min(.08,(now-last)/1000);
    last=now;
    ctx.clearRect(0,0,W,H);
    ctx.globalCompositeOperation='lighter';
    skyLights();
    gateway();
    water();
    flights();
    signals();
  }
  return {
    available:true,
    pulse(key) { if (running) pulses.set(key,t); },
    run(on) {
      if (on===running) return;
      running=on;
      if (on) { last=performance.now(); raf=requestAnimationFrame(frame); }
      else { cancelAnimationFrame(raf); pulses.clear(); ctx.clearRect(0,0,W,H); }
    }
  };
}
