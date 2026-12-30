// Original pixel portraits and night landscape for the preview. No network images.
const paths = {
  menu:'M3 5h18M3 12h18M3 19h18',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  down:'M6 9l6 6 6-6',
  bell:'M4 17c4-4-1-13 8-13s4 9 8 13H4M10 20q2 2 4 0M12 4V2',
  all:'M4 4h12v11H8l-4 4zM10 18h6l4 3V9h-1',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21c0-9 16-9 16 0',
  bookmark:'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z',
  hash:'M10 3L6 21M18 3l-4 18M4 9h17M3 15h17',
  box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 4.3l9 5',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9c1-5 9-2 4 2q-1 1-1 2M12 16v.4',
  tool:'M13 4a6 6 0 0 0-2 7L3 19l2 2 8-8a6 6 0 0 0 8-7l-4 4-3-3 4-4q-3-1-5 1z',
  spark:'M10 3q1 9 8 10-7 1-8 9-1-8-8-9 7-1 8-10zM19 2v6m-3-3h6',
  politics:'M2 9l10-6 10 6zM5 12v6m5-6v6m4-6v6m5-6v6M3 21h18',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20z',
  idea:'M9 17c0-4-4-4-4-8a7 7 0 1 1 14 0c0 4-4 4-4 8zM10 21h4',
  plus:'M5 12h14M12 5v14',
  pulse:'M1 12h5L10 3l4 18 4-9h5',
  trend:'M2 18l7-7 4 4 9-10m-7 0h7v7',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.5',
  flame:'M12 22C2 22 2 12 7 8c0 2 1 3 2 3 3-3 4-6 3-9 11 8 11 20 0 20zM12 21q-5-1 0-7 5 6 0 7z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  bars:'M5 20v-6M12 20V4M19 20V9',
  filter:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  close:'M5 5l14 14M19 5L5 19', back:'M20 12H4m7-7-7 7 7 7',
  send:'M3 3l19 9-19 9 3-9zM6 12h15',
  up:'M5 19L19 5M6 5h13v13',
  eye:'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  reply:'M20 11a8 8 0 1 0-15 4l-2 6 6-2a8 8 0 0 0 11-8z',
  right:'M9 6l6 6-6 6'
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="' + paths[name] + '"/>';
  return svg;
}

// Each row is ten pixels, mirrored along the nose.
const faces = [
  ['..........','..........','.......000','.....00111','....011122','...0112222','...0122222','..00110000','..02003333','..02033333','..01033443','..01033443','..01033333','...0100000','....011222','.....00000','....011003','...0112200','..01112221','..01011222'],
  ['..........','..........','..00......','..010...00','..02100011','..02311122','..02322222','..01222222','...0222222','..01220022','..02220322','..04422021','...0444440','....044444','.....00011','......0000','.....03333','....033003','...0333003','...0313333'],
  ['..........','......0000','.....01122','....011222','...0112222','...0122211','..01121000','..01210333','..01103333','..01033443','..01033443','.011033333','.011103333','0112100000','0001211111','...0012221','...0120000','..01211022','.011211022','.010110022'],
  ['..........','.......00.','....000220','...0122222','..01122212','..01211211','..01111100','..00100044','...0044444','..04000000','..04032000','...0000044','....044440','....044444','.....00000','......0444','....000111','...0111033','..01211003','..01111003'],
  ['..........','..........','..00......','..010.....','..01100000','..01212222','..01222222','..02222222','..02222222','..02200322','..02200322','.011222211','..02222440','.011222244','..00222222','....000000','.....01133','....022211','...0222222','...0112211']
];
const paints = [
  ['#072331','#1986a7','#96fffc','#0c3548','#4efeff','#258ca1'],
  ['#361a2e','#ee5b2c','#ffa138','#4a2d4b','#fff0ca','#f69664'],
  ['#1f163e','#7349df','#cb95ff','#1a133f','#fff68c','#945aef'],
  ['#241824','#914733','#ea9355','#24a39d','#ffd699','#65c6c2'],
  ['#2c183a','#c8528f','#ffabd7','#fff','#ffefca','#883f80'],
  ['#142a25','#288969','#abf191','#153231','#bdff80','#408662'],
  ['#291b32','#d48024','#ffdc79','#432042','#fff5dd','#ac6048'],
  ['#1b2343','#446bdb','#9db5ff','#111335','#84f3ff','#404d9e'],
  ['#261d42','#5c3cb1','#ae8cf7','#233558','#ffcfb5','#a28bec'],
  ['#142540','#3487c8','#72d6ff','#f1fbff','#cceeff','#3166ac']
];
function portrait(id) {
  const canvas = document.createElement('canvas');
  canvas.className = 'portrait';
  canvas.width = canvas.height = 20;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const colors = paints[id % paints.length];
  ctx.fillStyle = colors[5];
  ctx.fillRect(0,0,20,20);
  faces[id % faces.length].forEach((row,y) => [...row].forEach((key,x) => {
    if (key === '.') return;
    ctx.fillStyle = colors[key];
    ctx.fillRect(x,y,1,1);
    ctx.fillRect(19-x,y,1,1);
  }));
  return canvas;
}

function landscape(canvas) {
  const ctx = canvas.getContext('2d');
  let seed = 813;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const rect = (x,y,w,h,c) => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
  };
  const sky = ctx.createLinearGradient(0,10,0,99);
  ['#10131b','#171f3d','#293f6b','#5964a3','#fea995'].forEach((c,i) => sky.addColorStop(i/4,c));
  rect(0,0,160,124,sky);
  for (let i=0;i<125;i++) {
    const x=random()*160, y=random()*80;
    rect(x,y,1,1,i%4 ? '#98bbee80' : '#efffff');
    if (i%16 === 0) {
      rect(x-1,y,3,1,'#b4fffe90');
      rect(x,y-1,1,3,'#b4fffe90');
    }
  }
  const light = ctx.createRadialGradient(104,47,4,104,47,32);
  light.addColorStop(0,'#6bfff755');
  light.addColorStop(1,'#60efff00');
  rect(60,10,90,80,light);
  for (let x=-10;x<=10;x++) for (let y=-10;y<=10;y++)
    if (x*x+y*y<100 && (x-4)**2+(y+4)**2>86) rect(104+x,47+y,1,1,'#bdffff');
  for (let i=0;i<34;i++) rect(random()*160,60+random()*32,random()*30,1,'#ffc0d020');
  function pines(x,y,h,c) {
    rect(x,y-h,1,h,c);
    for (let i=2;i<h-2;i++) {
      const width=Math.floor((i+2)/5 - (i%5===0 ? 1 : 0));
      rect(x-width,y-h+i,2*width+1,1,c);
    }
  }
  const layers = ['#444e8c','#28386a','#142346','#0b142b','#080e1c'];
  layers.forEach((color,i) => {
    let jitter=0;
    for (let x=0;x<160;x++) {
      jitter = .88*jitter + (random()-.5)*3;
      const y = 85+i*8- Math.abs(x-88)*.22 + 7*Math.sin(x*.07+i*2) + jitter;
      rect(x,y,1,124-y,color);
      if (i>=2 && random()>.5) pines(x,Math.round(y)+3,Math.round(3+random()*(i-1)*4),color);
    }
  });
  for (const [x,h] of [[0,57],[9,50],[22,39],[30,23],[136,30],[148,47],[157,40]]) pines(x,121,h,'#070c18');
}
