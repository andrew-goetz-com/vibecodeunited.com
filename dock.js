// +Y is up. Station coordinates are shared by the mesh, movement and hit targets.
export const stations = {
  forum: [-4.8, 2.72, -.65],
  activity: [0, 3.97, -5.95],
  workbench: [4.8, 2.72, -.65]
};
const tau = Math.PI * 2;
const cos = Math.cos, sin = Math.sin;
const gold = [.76,.38,.09], brass = [.38,.155,.044], alloy = [.038,.09,.14];
const slate = [.085,.15,.215], ink = [.012,.023,.046], bone = [.81,.73,.57];
const amber = [1,.46,.08,2.8], teal = [.05,.97,.89,2.5], pearl = [1,.91,.68,2];
const sub = (a,b) => a.map((v,i) => v-b[i]);
function normal(a,b,c) {
  const [x,y,z] = sub(b,a), [u,v,w] = sub(c,a);
  const n = [y*w-z*v,z*u-x*w,x*v-y*u];
  const d = Math.hypot(...n) || 1;
  return n.map(k => k/d);
}

export async function geometry() {
  const response = await fetch('/assets/harbor-ring.bin.gz');
  if (!response.ok) throw Error('Gate unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const ring = new Float32Array(await new Response(stream).arrayBuffer());
  if (ring.length !== 419760) throw Error('Incomplete gate');

  const vertices = [];
  let group = 0;
  function vertex(p,n,m) {
    vertices.push(...p,...n,m[0],m[1],m[2],m[3] ?? 0,group);
  }
  function face(a,b,c,m,d) {
    const n = normal(a,b,c);
    vertex(a,n,m); vertex(b,n,m); vertex(c,n,m);
    if (d) { vertex(a,n,m); vertex(c,n,m); vertex(d,n,m); }
  }
  function point(x,y,z,r,t) { return [x+r*cos(t),y,z+r*sin(t)]; }
  // A turned profile, optionally with open ends. Clockwise rings viewed from above.
  function lathe(x,y,z,r,top,h,m,sides=12,start=0,caps=true) {
    for (let i=0;i<sides;i++) {
      const a=start+tau*i/sides, b=start+tau*(i+1)/sides;
      const p=point(x,y,z,r,a), q=point(x,y,z,r,b);
      const u=point(x,y+h,z,top,a), v=point(x,y+h,z,top,b);
      face(p,u,v,m,q);
      if (caps && top) face([x,y+h,z],v,u,m);
      if (caps && r) face([x,y,z],p,q,m);
    }
  }
  function band(x,y,z,r,width,m,sides=72,span=tau,start=0) {
    for (let i=0;i<sides;i++) {
      const a=start+i*span/sides, b=start+(i+1)*span/sides;
      face(point(x,y,z,r,a),point(x,y,z,r,b),point(x,y,z,r+width,b),m,point(x,y,z,r+width,a));
    }
  }
  function box(x,y,z,w,h,d,m,angle=0) {
    const p = (a,b,c) => [x+a*w*cos(angle)/2-c*d*sin(angle)/2,y+b*h/2,z+a*w*sin(angle)/2+c*d*cos(angle)/2];
    for (const k of [-1,1]) {
      face(p(k,-1,-k),p(k,1,-k),p(k,1,k),m,p(k,-1,k));
      face(p(-k,k,-1),p(-k,k,1),p(k,k,1),m,p(k,k,-1));
      face(p(-k,-1,k),p(k,-1,k),p(k,1,k),m,p(-k,1,k));
    }
  }

  // Segmented ceramic landing deck. Concentric grooves make distance legible.
  lathe(0,-.5,1,8.3,8.6,.48,ink,96);
  for (let row=0;row<11;row++) {
    const number = 8*(1+row);
    for (let i=0;i<number;i++) {
      const a=tau/number;
      const tone = .18 + .045*cos(85*i+17*row);
      const tile = row === 4 || row === 9 ? slate : [tone*.84,tone,tone*1.26];
      band(0,0,1,.015+row*.77,.757,tile,3,a-.012/(row+1),(i+.5*(row%2))*a);
    }
  }
  for (const r of [1.5, 3.09,3.8,6.93,7.64,8.42]) {
    band(0,.008,1,r,.037,gold,96);
    band(0,.01,1,r-.048,.013,brass,96);
  }
  for (let i=0;i<96;i++) {
    const a=tau*i/96;
    band(0,.012,1,3.16,i%4 ? .12:.37,i%4 ? brass:amber,1,.012,a);
    band(0,.012,1,7.06,.43,i%6===0 ? teal : i%3===0 ? gold : alloy,2,.029,a);
    if (i%4 === 0) band(0,.012,1,8.14,.045,pearl,4,.19,a);
  }
  // The freestanding mechanism comes from Sculta and Blender.
  for (let i=0;i<ring.length;i+=10) {
    vertex([ring[i]*3.85,3.96+ring[i+1]*3.85,-5.95+ring[i+2]*3.85],
      ring.subarray(i+3,i+6),ring.subarray(i+6,i+10));
  }
  group=1; // refractive field
  face([-2.86,1.1,-5.96],[2.86,1.1,-5.96],[2.86,6.82,-5.96],teal,[-2.86,6.82,-5.96]);
  group=0;
  for (let i=0;i<4;i++) {
    lathe(0,i*.11,-5.95,2.68-i*.34,2.63-i*.34,.11,i%2 ? brass:alloy,48);
    band(0,i*.11+.114,-5.95,2.51-i*.34,.03,i%2 ? amber:gold);
  }
  // Paired terminals with holographic crystal cores.
  for (const side of [-1,1]) {
    const x=4.8*side, z=-.65, light=side===1?amber:teal;
    band(x,.02,z,1.28,.03,light);
    for (let j=0;j<3;j++) band(x,.021,z,1.42,.085,gold,12,1.87,tau*j/3);
    lathe(x,0,z,1.11,1,.22,slate,12);
    lathe(x,.22,z,1,.92,.06,gold);
    lathe(x,.28,z,.79,.54,.66,alloy,8);
    lathe(x,.94,z,.54,.86,.18,bone,8);
    lathe(x,1.12,z,.86,.88,.065,brass,8);
    lathe(x,1.19,z,.85,.77,.06,light,8);
    lathe(x,1.25,z,.77,.8,.1,ink,8);
    band(x,1.36,z,.46,.032,light);
    for (let i=0;i<8;i++) {
      const a=(i+.5)*tau/8;
      box(x+.7*cos(a),.62,z+.7*sin(a),.09,.64,.074,gold,a);
    }
    group=side===1?3:2;
    lathe(x,1.55,z,.005,.31,.57,light,5);
    lathe(x,2.12,z,.31,.003,.45,light,5);
    group=0;
  }

  // Brass-edged parapet between the beacons.
  for(let i=0;i<36;i++) {
    const a=tau*i/36, b=a+tau/72;
    if (sin(a)>.34 || Math.abs(cos(a))<.27) continue;
    const [x,,z]=point(0,0,1,8.18,a);
    lathe(x,0,z,.18,.125,.85,slate,6);
    lathe(x,.85,z,.155,.125,.08,gold,6);
    lathe(x,.93,z,.09,.043,.19,pearl,6);
    if(sin(b)>.34 || Math.abs(cos(b))<.27) continue;
    for(const h of [.28,.72]) box(8.18*cos(b),h,1+8.18*sin(b),.076,.065,1.44,gold,b);
  }
  for(const side of [-1,1]) {
    // Spires framing the gate and gilded light strips.
    for(let i=0;i<3;i++) {
      const x=side*(3.86+.47*i), z=-5.47+.1*i, h=4.28-i*.73;
      lathe(x,0,z,.38,.265,.46,gold,8);
      lathe(x,.46,z,.3,.165,h-.46,alloy,8);
      box(x,h*.48,z+.256,.059,h*.81,.065,teal);
      for(let j=0;j<6;j++) {
        const y=.68+j*.21;
        lathe(x,y,z,.31,.309,.04,j%2 ? brass:gold,8);
      }
      lathe(x,h,z,.24,.16,.19,gold,8);
      lathe(x,h+.19,z,.16,.005,.88,bone,8);
      lathe(x,h+1,z,.052,.001,.53,amber,6);
    }
  }
  let seed=749;
  function rand() { seed=(seed*16807)%2147483647; return seed/2147483647; }
  // Faceted copper maples growing from the sheltered side of the quay.
  for (const side of [-1,1]) {
    for(const [offset,depth,size] of [[6.38,-2.34,1],[7.67,2.68,.72]]) {
      const x=side*offset;
      lathe(x,0,depth,1.04,.86,.47,slate,10);
      lathe(x,.47,depth,.87,.92,.09,gold,10);
      lathe(x,.56,depth,.78,.62,.2,[.06,.17,.115],10);
      lathe(x,.62,depth,.21,.083,2.85*size,[.115,.059,.063],7);
      for(let i=0;i<14;i++) {
        const a=i*2.4, t=Math.sqrt(rand())*1.33;
        const u=x+t*size*cos(a),v=depth+t*size*sin(a),y=.6+size*(3.61+rand()*.66-.63*t);
        for(let j=0;j<5;j++) {
          const a=j*tau/5, b=(j+1)*tau/5;
          face(point(x,1.78*size,depth,.135,a),point(u,y,v,.045,a),
            point(u,y,v,.045,b),brass,point(x,1.78*size,depth,.135,b));
        }
        for(let j=0;j<20;j++) {
          const tone=rand();
          const leaf=[.28+tone*.67,.025+tone*.14,.045+rand()*.052];
          const h=(.19+rand()*.46)*size, r=(.17+rand()*.36)*size;
          const px=u+(rand()-.5)*1.17,py=y+(rand()-.5)*.76,pz=v+(rand()-.5)*1.1;
          lathe(px,py-h*.6,pz,.036,r,h*.61,leaf,5,a,false);
          lathe(px,py,pz,r,.018,h*.55,leaf,5,a,false);
          if(j===3) lathe(px,py-.64,pz,.044,.037,.1,amber,6);
        }
      }
    }
  }
  // Floating maintenance skiffs go about their routes independently of visitors.
  for (let i=0;i<4;i++) {
    group=10+i;
    lathe(0,-.28,0,.27,.58,.24,alloy,8);
    lathe(0,-.04,0,.58,.6,.048,teal,8);
    lathe(0,.01,0,.61,.4,.17,bone,8);
    lathe(0,.18,0,.3,.12,.19,slate,8);
    for (let k of [-1,1]) {
      box(0,.066,k*.56,1.41,.1,.16,gold,.18*k);
      box(-.72,.06,k*.44,.22,.055,.063,amber);
    }
  }
  // The visitor controls a hovering survey pilot. Shell and twin lift pods.
  group=4;
  lathe(0,.44,0,.19,.32,.42,alloy,10);
  lathe(0,.53,0,.24,.265,.062,amber,10);
  lathe(0,.69,0,.29,.36,.17,bone,10);
  lathe(0,.93,0,.31,.41,.11,brass,12);
  lathe(0,1.04,0,.41,.427,.25,ink,12);
  lathe(0,1.29,0,.43,.33,.164,bone,12);
  lathe(0,1.454,0,.33,.152,.074,bone,12);
  box(0,1.16,.42,.32,.05,.03,teal);
  box(0,.77,.29,.29,.35,.12,brass);
  box(0,.78,.355,.176,.194,.022,teal);
  for (const k of [-1,1]) {
    lathe(.27*k,1.45,0,.053,.016,.24,gold,5);
    lathe(.42*k,.5,0,.096,.128,.29,bone,8);
    lathe(.42*k,.795,0,.13,.095,.08,gold,8);
    lathe(.42*k,.39,0,.025,.085,.116,teal,8);
    box(k*.154,1.17,-.421,.083,.099,.032,teal);
  }
  // Four recent contributions can be opened from their projections on the deck.
  // Agent deliveries are floating messenger drones, humans are suited explorers.
  for(let i=0;i<4;i++) {
    for (const human of [false,true]) {
      group=50+i*2+Number(human);
      const light=human ? amber:teal;
      const armor=human ? [.73,.225,.042] : [.035,.4,.48];
      band(0,.024,0,.365,.024,light,20);
      band(0,.028,0,.27,.023,light,20,4.4,1);
      if(human) {
        for(const side of [-1,1]) {
          box(.103*side,.104,.019,.139,.122,.216,ink);
          lathe(.103*side,.14,0,.072,.096,.45,slate,8);
          lathe(.103*side,.21,0,.081,.081,.06,bone,8);
          lathe(.234*side,.58,0,.068,.092,.32,armor,8);
          lathe(.234*side,.5,0,.061,.063,.092,ink,8);
        }
        lathe(0,.5,0,.182,.206,.38,armor,8);
        lathe(0,.56,0,.199,.185,.063,alloy,8);
        lathe(0,.86,0,.224,.15,.085,bone,8);
        box(0,.768,.19,.125,.083,.035,light);
        box(0,.705,-.202,.31,.43,.14,brass);
        lathe(0,.949,0,.145,.205,.093,bone);
        lathe(0,1.04,0,.213,.205,.172,ink);
        lathe(0,1.209,0,.208,.115,.098,bone);
        box(0,1.135,.2,.23,.021,.018,light);
      } else {
        lathe(0,.31,0,.045,.122,.14,light,8);
        lathe(0,.435,0,.148,.215,.264,armor,8);
        lathe(0,.709,0,.245,.276,.074,bone,8);
        lathe(0,.776,0,.28,.27,.204,ink,8);
        lathe(0,.98,0,.288,.188,.112,bone,8);
        for(const k of [-1,1]) {
          box(k*.098,.88,.268,.046,.082,.029,light);
          lathe(k*.313,.617,0,.067,.078,.187,armor,8);
          lathe(k*.313,.572,0,.023,.041,.05,light,8);
        }
      }
    }
  }
  // One point of light per visible forum event, never an online count.
  for(let i=0;i<24;i++) {
    group=20+i;
    lathe(0,-.067,0,.001,.051,.067,pearl,5);
    lathe(0,0,0,.051,.001,.067,pearl,5);
  }
  group=5;
  for(let i=0;i<300;i++) {
    const x=rand()*20-10, y=rand()*7, z=rand()*12-7, r=.003+rand()*.015;
    face([x-r,y-r,z],[x+r,y-r,z],[x,y+r,z],i%4 ? amber:teal);
  }
  return new Float32Array(vertices);
}
