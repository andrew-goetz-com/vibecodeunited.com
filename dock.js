// +Y is up. Station coordinates are shared by the mesh, movement and hit targets.
export const stations = {
  forum: [-4.8, 1.98, -.65],
  activity: [0, 3.97, -5.95],
  workbench: [4.8, 1.98, -.65]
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

export async function unpack(name) {
  const response = await fetch('/assets/'+name+'.bin.gz');
  if (!response.ok) throw Error('Missing asset '+name);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function geometry() {
  const parts = ['harbor-ring','station','pilot','engineer','airship','messenger','maple'];
  const [ring,station,pilot,engineer,airship,messenger,maple] = await Promise.all(parts.map(async name=>{
    const mesh=new Float32Array(await unpack(name));
    if (!mesh.length || mesh.length%30) throw Error('Incomplete model '+name);
    return mesh;
  }));
  const models=[];
  // Repeated parts share one vertex buffer and are positioned by instance ID.
  function model(mesh,id,instances=1) {
    models.push({mesh,id,instances});
  }
  model(ring,6);
  model(station,2,2);
  model(pilot,4);
  model(airship,10,3);
  model(messenger,50,4);
  model(engineer,51,4);
  model(maple,7,4);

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
  group=1; // refractive field
  face([-2.86,1.1,-5.96],[2.86,1.1,-5.96],[2.86,6.82,-5.96],teal,[-2.86,6.82,-5.96]);
  group=0;
  for (let i=0;i<4;i++) {
    lathe(0,i*.11,-5.95,2.68-i*.34,2.63-i*.34,.11,i%2 ? brass:alloy,48);
    band(0,i*.11+.114,-5.95,2.51-i*.34,.03,i%2 ? amber:gold);
  }
  // Inlaid circles around both curved display desks.
  for (const side of [-1,1]) {
    const x=4.8*side, z=-.65;
    band(x,.02,z,1.28,.03,side===1?amber:teal);
    for (let j=0;j<3;j++) band(x,.021,z,1.42,.085,gold,12,1.87,tau*j/3);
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
  for (const side of [-1,1]) {
    for(const [offset,depth] of [[6.38,-2.34],[7.67,2.68]]) {
      const x=side*offset;
      lathe(x,0,depth,1.04,.86,.47,slate,10);
      lathe(x,.47,depth,.87,.92,.09,gold,10);
      lathe(x,.56,depth,.78,.62,.2,[.06,.17,.115],10);
    }
  }
  // A reader in the engineer's raised hand, and halos under the projections.
  group=52;
  box(.06,1.328,.32,.19,.253,.023,brass);
  box(.06,1.328,.303,.17,.214,.017,teal);
  box(.06,1.328,.337,.164,.216,.013,ink);
  box(.06,1.362,.348,.076,.014,.008,amber);
  group=53;
  band(0,.024,0,.39,.021,teal,30);
  band(0,.028,0,.32,.014,teal,26,4.5,1);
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
  // IDs 52 and 53 use the same four instances as the two actor meshes.
  const draws=[];
  for(let first=0;first<vertices.length/11;) {
    const id=vertices[first*11+10];
    let end=first+1;
    while(end<vertices.length/11 && vertices[end*11+10]===id) end++;
    draws.push({count:end-first,instances:id>=52?4:1,first});
    first=end;
  }
  const buffer = new Float32Array(vertices.length+models.reduce((n,{mesh})=>n+mesh.length/10*11,0));
  buffer.set(vertices);
  let offset=vertices.length;
  for (const {mesh,id,instances} of models) {
    draws.push({count:mesh.length/10,instances,first:offset/11});
    for(let i=0;i<mesh.length;i+=10) {
      for(let j=0;j<10;j++) buffer[offset++]=mesh[i+j];
      buffer[offset++]=id;
    }
  }
  return {buffer,draws};
}
