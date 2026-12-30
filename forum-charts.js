'use strict';
function node(tag, cls, ...children) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  element.append(...children);
  return element;
}
const colors = ['#4ce3d0','#b494ff','#ffae70'];
const metrics = ['Views','Replies','Topics'];

// Draw one smooth, bounded cubic between each pair of samples. Text is always
// rendered separately so the chart can stretch without distorting labels.
function curve(values, color, width, height, key, max) {
  const points = values.map((v,i) => [i*width/(values.length-1), height-v/max*height]);
  // Flat at extrema, otherwise follow the gentler of the neighboring slopes.
  const slopes = points.map(([,y],i) => {
    const left = y - (points[i-1]?.[1] ?? y);
    const right = (points[i+1]?.[1] ?? y) - y;
    return left*right > 0 ? Math.sign(left)*Math.min(Math.abs(left),Math.abs(right)) : 0;
  });
  let d = 'M' + points[0];
  for (let i=1;i<points.length;i++) {
    const [x,y] = points[i], [px,py] = points[i-1];
    const dx = (x-px)/3;
    d += ' C' + [px+dx,py+slopes[i-1]/3,x-dx,y-slopes[i]/3,x,y];
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  // Only numeric coordinates, fixed color constants and internal IDs enter SVG.
  svg.innerHTML = `<defs><linearGradient id="${key}" x2="0" y2="1">
    <stop stop-color="${color}" stop-opacity=".32"/>
    <stop offset="1" stop-color="${color}" stop-opacity=".01"/>
    </linearGradient></defs>
    <path d="${d} V${height} H0 Z" fill="url(#${key})"/>
    <path d="${d}" pathLength="1" class="line" stroke="${color}" fill="none" vector-effect="non-scaling-stroke"/>`;
  return svg;
}

function drawChart(values, range, metric, start, step, viewsSince) {
  const chart = document.getElementById('chart');
  const max = Math.max(1, Math.ceil(Math.max(...values)*1.12));
  const color = colors[metric];
  const plot = node('div','plot',curve(values,color,600,115,'area',max));
  const marker = node('div','marker'), tip = node('span','tooltip');
  const ticks = node('div','ticks');
  const last = values.length-1;
  const date = (i,full) => {
    const ms = (range === 24 ? 23 : (range-1)*24) * 3600000;
    const bucket = !full && range===7 ? Math.round(i/last*6)*4+3 : Math.round(i);
    const time = new Date(step ? start + bucket*step : Date.now() - (1-i/last)*ms);
    if (range === 24) return time.toLocaleString('en',{hour:'numeric'});
    return time.toLocaleString('en', {month:'short',day:'numeric',...(full && range===7 && {hour:'numeric'})});
  };
  const tickCount = range === 7 ? 7 : 6;
  for (let i=0;i<tickCount;i++) ticks.append(node('span','',date(i*last/(tickCount-1))));
  let index = last;
  function highlight(i,active) {
    index = Math.max(0,Math.min(i,last));
    const x = index/last*100;
    plot.style.setProperty('--x',x+'%');
    plot.style.setProperty('--y',100-values[index]/max*100+'%');
    plot.classList.toggle('explore',active);
    tip.style.left = 'clamp(72px,' + x + '%,100% - 72px)';
    const untracked = metric===0 && viewsSince && start+(index+1)*step<=viewsSince;
    tip.textContent = date(index,true)+' · '+(untracked ? 'Not tracked' : values[index].toLocaleString()+' '+metrics[metric].toLowerCase());
    chart.setAttribute('aria-valuenow',index);
    chart.setAttribute('aria-valuetext',tip.textContent);
  }
  chart.setAttribute('aria-valuemin',0);
  chart.setAttribute('aria-valuemax',last);
  chart.style.setProperty('--line',color);
  plot.append(marker,tip);
  chart.replaceChildren(plot,ticks);
  chart.onpointerdown = chart.onpointermove = e => {
    const box = plot.getBoundingClientRect();
    highlight(Math.round((e.clientX-box.left)/box.width*last),true);
  };
  chart.onpointerleave = chart.onblur = () => highlight(last,false);
  chart.onfocus = () => highlight(index,true);
  chart.onkeydown = e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      highlight(index+(e.key==='ArrowRight'?1:-1),true);
    }
  };
  highlight(last,false);
}
