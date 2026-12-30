import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Small DOM adapter: runs the production controller with a controllable frame clock.
// No browser dependency; the rendered WebGL scene is separately testable.
test('one click starts a responsive continuous opening; silent, skip and reduced motion', () => {
  function boot(reduced = false) {
    let now = 0, nextId = 1;
    const frames = new Map(), els = new Map(), draws = [];
    const context = {clearRect(){}, fillRect(){}, save(){}, restore(){}, setTransform(){},
      translate(){}, rotate(){}, scale(){}, setLineDash(){}, beginPath(){}, stroke(){},
      moveTo(){}, lineTo(){}, rect(){}, createRadialGradient(){return {addColorStop(){}}}};
    class Element {
      constructor() {
        this.hidden = false; this.open = false; this.clientWidth = 800; this.clientHeight = 600;
        this.dataset = {}; this.attrs = new Map(); this.events = {}; this.lastChild = {textContent:''};
        const values = new Set();
        this.classList = {add:x=>values.add(x), remove:(...xs)=>xs.forEach(x=>values.delete(x)),
          contains:x=>values.has(x), toggle:(x,b)=>b?values.add(x):values.delete(x)};
        this.style = {setProperty(){},removeProperty(){}};
      }
      addEventListener(k,fn){ (this.events[k]??=[]).push(fn); }
      fire(k,props={}){for(const fn of this.events[k]??[])fn({preventDefault(){},...props});}
      querySelector(){return new Element()}
      getContext(){return context}
      getBoundingClientRect(){return {left:0,top:0,width:800,height:600}}
      setAttribute(k,v){this.attrs.set(k,v)}
      getAttribute(k){return this.attrs.get(k)}
      toggleAttribute(){}
      focus(){}
      showModal(){this.open=true}
      close(){this.open=false}
      contains(){return false}
    }
    const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const get = s => {
      if (s.startsWith('#') && !html.includes('id="' + s.slice(1) + '"')) return null;
      if (!els.has(s)) els.set(s,new Element());
      return els.get(s);
    };
    const root = new Element(); if(!reduced)root.classList.add('awaiting');
    const document = new Element(); document.querySelector=get; document.createElement=()=>new Element(); document.head=new Element(); document.head.append=()=>{};
    document.documentElement=root;document.hidden=false;
    const window = new Element();
    let changes=()=>{}, playCalls=0, assigned=null; const stored={};
    const anthem={available:true,playing:false,muted:false,onChange:fn=>changes=fn,
      stop(){this.playing=false;changes()}, pause(){this.playing=false;changes()},
      setMuted(v){this.muted=v;changes()}, play(){this.playing=true;playCalls++;changes()},
      sample(){return 0},toggle(){}};
    const requestAnimationFrame=fn=>{const id=nextId++;frames.set(id,fn);return id};
    const sandbox={document,window,location:{hash:'#test',assign:url=>assigned=url},scrollY:0,devicePixelRatio:1,
      matchMedia:q=>({matches:q.includes('reduced')?reduced:false,addEventListener(){}}),
      performance:{now:()=>now},requestAnimationFrame,cancelAnimationFrame:id=>frames.delete(id),
      createScene:()=>({lost:false,draw:v=>draws.push(v)}),createAnthem:()=>anthem,INTRO_SECONDS:14.4,
      sessionStorage:{setItem:(k,v)=>stored[k]=v},setTimeout(){},clearTimeout(){},getComputedStyle:()=>({objectPosition:'50% 50%'})};
    const code=readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*\r?\n/gm,'');
    runInNewContext(code,sandbox);
    const step=ms=>{now+=ms;const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(now));};
    return {get,step,draws,window,playCalls:()=>playCalls,assigned:()=>assigned,stored};
  }
  const x=boot();
  assert.equal(x.get('#film').open,true);
  x.step(60_000);
  assert.equal(x.get('#film').open,true);
  assert.equal(x.get('#film').dataset.phase,'invite');
  x.get('#film').fire('pointermove',{clientX:720,clientY:90});
  x.step(32);
  assert.ok(x.draws.at(-1).look[0]>0);
  x.get('#volume').fire('click');
  assert.equal(x.playCalls(),0);
  x.get('#enter').fire('click');
  assert.equal(x.playCalls(),0);
  assert.equal(x.get('#film').dataset.phase,'journey');
  for(let i=0;i<100;i++)x.step(50);
  assert.ok(x.draws.at(-1).open>.8);
  assert.equal(x.get('#film').open,true);
  const before=x.draws.at(-1).travel;
  for(let i=0;i<140;i++)x.step(50);
  assert.ok(x.draws.at(-1).travel>before);
  assert.equal(x.get('#film').open,true);
  x.step(2500);
  // The completed flight lands in the shipyard world, arrival flag set.
  assert.equal(x.assigned(),'/shipyard');
  assert.equal(x.stored['vcu-arriving'],'1');
  // Back/forward-cache restore must not trap the visitor in the dialog.
  assert.equal(x.get('#film').open,true);
  x.window.fire('pageshow',{persisted:true});
  assert.equal(x.get('#film').open,false);
  x.get('#watch').fire('click');
  x.get('#volume').fire('click');
  assert.equal(x.playCalls(),0);
  x.get('#enter').fire('click');
  assert.equal(x.playCalls(),1);
  x.get('#close-film').fire('click');
  assert.equal(x.get('#film').open,false);
  const r=boot(true);
  assert.equal(r.get('#film').open,false);
  r.get('#watch').fire('click');
  r.get('#volume').fire('click');
  r.get('#enter').fire('click');
  assert.equal(r.get('#film').open,false);
});
