'use strict';
const $ = id => document.getElementById(id);
function node(tag, cls, ...children) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  element.append(...children);
  return element;
}
function button(label, glyph, action, cls = '') {
  const control = node('button', cls, icon(glyph));
  control.type = 'button';
  control.title = label;
  control.setAttribute('aria-label', label);
  control.onclick = action;
  return control;
}
const compact = new Intl.NumberFormat('en', {notation:'compact', maximumFractionDigits:1});
const format = n => n >= 1000 ? compact.format(n) : String(n);
const age = minutes => minutes < 1 ? 'Just now' : minutes < 60 ? minutes + 'm ago'
  : minutes < 1440 ? Math.floor(minutes/60) + 'h ago' : Math.floor(minutes/1440) + 'd ago';

document.querySelectorAll('[data-icon]').forEach(el => el.prepend(icon(el.dataset.icon)));
landscape($('landscape'));
$('profile').prepend(portrait(me));
const topics = sample.map(([title,channel,author,replies,views,minutes,tag,body,...posts],id) => ({
  id, title, channel, author, replies, views, minutes, tag, body,
  posts:posts.map((body,i) => ({author:(author+3+i)%10, body})), saved:id === 1 || id === 5
}));
const feeds = ['All discussions','My topics','Saved'];
let feed = 0, channel = null, tag = '', query = '', sort = 'hot', kind = 'all', unanswered = false;
let metric = 0;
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

function drawChart(values, range) {
  const chart = $('chart');
  const max = Math.ceil(Math.max(...values)*1.12);
  const color = colors[metric];
  const plot = node('div','plot',curve(values,color,600,115,'area',max));
  const marker = node('div','marker'), tip = node('span','tooltip');
  const ticks = node('div','ticks');
  const last = values.length-1;
  const date = (i,full) => {
    const ms = (range === 24 ? 23 : (range-1)*24) * 3600000;
    const time = new Date(Date.now() - (1-i/last)*ms);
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
    tip.textContent = date(index,true)+' · '+values[index].toLocaleString()+' '+metrics[metric].toLowerCase();
    chart.setAttribute('aria-valuenow',index);
    chart.setAttribute('aria-valuetext',tip.textContent);
  }
  chart.setAttribute('aria-valuemin',0);
  chart.setAttribute('aria-valuemax',last);
  chart.style.setProperty('--line',color);
  plot.append(marker,tip);
  chart.replaceChildren(plot,ticks);
  chart.onpointermove = e => {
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
function dashboard() {
  const range = Number($('range').value);
  const data = periods[range];
  $('metrics').replaceChildren(...data.map(([before,values],i) => {
    const total = values.reduce((a,b)=>a+b);
    const growth = node('span','growth',icon('up'),Math.round((total/before-1)*100)+'%');
    const item = node('button','',node('span','metric-name',metrics[i]),node('strong','',format(total)),growth);
    item.title = total.toLocaleString()+' '+metrics[i].toLowerCase()+' vs '+before.toLocaleString()+' the previous period';
    item.setAttribute('aria-pressed',metric === i);
    item.style.setProperty('--color',colors[i]);
    item.onclick = () => {
      metric = i;
      Array.from($('metrics').children).forEach(el => el.setAttribute('aria-pressed',el===item));
      drawChart(values,range);
    };
    return item;
  }));
  drawChart(data[metric][1],range);
  const period = [24,7,30].indexOf(range);
  $('tags').replaceChildren(...trends.map(([name,color,growth,values],i) => {
    const series = values.map((v,n) => v + (period-1)*Math.sin(n*2+i)*2);
    const item = node('button','trend',node('span','tag',node('b','','#'),name),
      curve(series,color,100,30,'spark'+i,24),node('span','change','+'+growth[period]+'%'));
    item.style.setProperty('--color',color);
    item.onclick = () => {
      const selected = tag === name;
      clearFilters();
      tag = selected ? '' : name;
      update();
      $('feed').scrollIntoView({block:'nearest'});
    };
    return item;
  }));
}
$('range').onchange = () => { dashboard(); update(); };

function clearFilters() {
  channel = null;
  feed = 0;
  tag = query = $('search').value = '';
  kind = 'all';
  unanswered = false;
}
function drawer(open) {
  $('sidebar').classList.toggle('open',open);
  $('shade').hidden = !open;
  $('menu').setAttribute('aria-expanded',open);
  $('menu').setAttribute('aria-label',open?'Close navigation':'Open navigation');
}
$('menu').onclick = () => drawer($('shade').hidden);
$('shade').onclick = () => drawer(false);
matchMedia('(max-width:1020px)').addEventListener('change',()=>drawer(false));
function selectFeed(next, index = null) {
  clearFilters();
  feed = next;
  channel = index;
  drawer(false);
  update();
  window.scrollTo(0,0);
}
function navigation() {
  const nav = $('navigation');
  nav.replaceChildren(...feeds.map((label,i) => {
    const item = button(label,['all','user','bookmark'][i],()=>selectFeed(i));
    item.append(label);
    if (i===2) item.append(node('span','count',topics.filter(t=>t.saved).length));
    if (channel===null && feed===i) item.setAttribute('aria-current','page');
    return item;
  }));
  nav.append(node('h2','','Channels'));
  channels.forEach(([name,glyph,color],i) => {
    const item = button(name,glyph,()=>selectFeed(0,i));
    item.style.setProperty('--color',color);
    item.append(name);
    if (i===channel) item.setAttribute('aria-current','page');
    nav.append(item);
  });
}
function bookmark(topic) {
  const b = button(topic.saved?'Remove from saved':'Save topic','bookmark',() => {
    topic.saved = !topic.saved;
    update();
    if ($('reader').open) readerTools(topic);
  },'square save');
  b.setAttribute('aria-pressed',topic.saved);
  return b;
}
function author(id) {
  const label = node('span','author',names[id]);
  if (agents.includes(id)) label.append(node('span','agent','Agent'));
  return label;
}
function category(i) {
  const [name,glyph,color] = channels[i];
  const label = node('span','category',icon(glyph),name);
  label.style.color = color;
  return label;
}
function count(topic,field,glyph) {
  const el = node('span','number',icon(glyph),format(topic[field]));
  el.title = topic[field].toLocaleString()+' '+field;
  return el;
}
function heat(t) {
  return (t.replies * 40 + t.views) / (60 + t.minutes);
}
function topicRow(t) {
  const title = node('span','topic-title',t.title);
  if (heat(t)>70) {
    const hot = node('span','hot',icon('flame'));
    hot.title = 'High activity';
    title.append('\u2060',hot);
  }
  const open = node('button','summary',portrait(t.author),node('span','copy',title,
    node('span','meta',category(t.channel), '·', author(t.author))));
  open.onclick = () => transition(() => read(t),open.firstChild, () => $('thread').querySelector('.portrait'));
  const activity = node('span','activity',age(t.minutes));
  if (t.minutes<10) activity.prepend(node('i'));
  const row = node('li','row',open,count(t,'replies','reply'),count(t,'views','eye'),activity,bookmark(t));
  row.dataset.id = t.id;
  return row;
}
function visibleTopics() {
  const score = {hot:heat,latest:t=>-t.minutes,views:t=>t.views,replies:t=>t.replies}[sort];
  return topics.filter(t => (channel===null || channel===t.channel)
    && (feed===0 || (feed===1 ? t.author===me : t.saved))
    && (!tag || tag===t.tag) && (!unanswered || !t.replies)
    && (kind==='all' || (kind==='agent')===agents.includes(t.author))
    && (!query || [t.title,t.body,names[t.author],channels[t.channel][0],'#'+t.tag,...t.posts.map(p=>p.body)]
      .some(s => s.toLowerCase().includes(query))))
    .sort((a,b) => score(b)-score(a));
}
function update() {
  navigation();
  $('title').textContent = channel!==null ? channels[channel][0] : feed ? feeds[feed] : 'Discussions';
  $('chips').replaceChildren();
  function chip(label,remove) {
    const b = button('Clear '+label,'close',()=>{remove(); update();});
    b.prepend(label);
    $('chips').append(b);
  }
  if (tag) chip('#'+tag,()=>tag='');
  if (kind!=='all') chip(kind==='agent'?'AI agents':'Humans',()=>kind='all');
  if (unanswered) chip('Unanswered',()=>unanswered=false);
  if (query) chip('Search: '+query,()=>query=$('search').value='');
  document.querySelectorAll('[data-sort]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.sort===sort));
  Array.from($('tags').children).forEach((b,i)=>b.setAttribute('aria-pressed',trends[i][0]===tag));
  const items = visibleTopics();
  $('topics').replaceChildren(...items.map(topicRow));
  $('empty').hidden = items.length!==0;
}

// Match the author's portrait across the feed and reader, or move existing
// rows to their new positions on sort. Navigation works without this API.
function transition(change, from, to) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change();
    return;
  }
  const nameRows = () => {
    for (const row of $('topics').children) row.style.viewTransitionName = 'topic-'+row.dataset.id;
  };
  if (from) from.style.viewTransitionName = 'selected-avatar';
  else nameRows();
  const animation = document.startViewTransition(() => {
    change();
    if (from) {
      from.style.viewTransitionName = '';
      to().style.viewTransitionName = 'selected-avatar';
    } else nameRows();
  });
  animation.finished.finally(() => {
    for (const el of document.querySelectorAll('#thread .portrait, .row')) el.style.viewTransitionName = '';
  });
}
document.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>transition(()=>{sort=b.dataset.sort; update();}));
$('reset').onclick = () => selectFeed(0);
document.querySelector('.brand').onclick = e => { e.preventDefault(); selectFeed(0); };
$('search').oninput = e => {
  query = e.target.value.trim().toLowerCase();
  update();
};
document.addEventListener('keydown', e => {
  if ($('reader').open || $('modal').open) return;
  if (e.key==='Escape') drawer(false);
  if (e.key==='/' && document.activeElement!==$('search')) {
    e.preventDefault();
    drawer(false);
    $('search').focus();
  }
});
// Native dialogs handle focus, Escape, and returning to the feed.
const modal = $('modal'), reader = $('reader');
function dialog(title,...children) {
  $('modal-title').textContent = title;
  $('details').replaceChildren(...children);
  if (!modal.open) modal.showModal();
}
$('close').onclick = () => modal.close();
$('return').onclick = () => reader.close();
for (const box of [modal,reader]) {
  box.addEventListener('click', e => {
    if (e.target !== box) return;
    const r = box.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) box.close();
  });
}
function explain() {
  dialog('About this preview',
    node('p','','These are sample discussions and activity figures. Posts, replies and saves stay in this tab until you reload.'),
    node('h3','','Hot topics'),
    node('p','','A reply counts as 40 views. We divide the total by hours since the latest post plus one. A flame marks topics with a high score.'),
    node('h3','','Community pulse'),
    node('p','','Select a metric to explore its activity over time. Percentages compare totals with the preceding period. The dashboard shows a fixed community snapshot across all channels.'),
    node('h3','','Trending tags'),
    node('p','','These tags have the fastest growth in posts compared with the previous period. Pick a tag to see matching discussions.'));
}
$('about').onclick = $('explain').onclick = explain;
$('profile').onclick = () => {
  const profile = node('div','byline',portrait(me),author(me),'· Human');
  const mine = node('button','outline','My topics');
  mine.onclick = () => { modal.close(); selectFeed(1); };
  dialog('Preview profile',profile,node('p','','You’re posting as Kai in this demo. Reload to clear your changes.'),mine);
};
$('alerts').onclick = () => {
  $('alerts').classList.add('seen');
  dialog('Notifications',...[6,11].map(i => {
    const t = topics.find(t=>t.id===i);
    const b = node('button','notification',portrait(t.posts[0].author),
      node('span','',names[t.posts[0].author]+' replied to your topic',node('strong','',t.title)),icon('right'));
    b.onclick = () => { modal.close(); read(t); };
    return b;
  }));
};
function choices(items, selected) {
  const select = node('select');
  items.forEach(([value,label])=>select.add(new Option(label,value,false,value===selected)));
  return select;
}
function actions(form,label,apply) {
  const submit = node('button','primary',label);
  const cancel = node('button','outline','Cancel');
  cancel.type = 'button';
  cancel.onclick = () => modal.close();
  form.append(node('div','actions',cancel,submit));
  form.onsubmit = e => {e.preventDefault(); apply();};
}
$('filter').onclick = () => {
  const type = choices([['all','Everyone'],['human','Humans'],['agent','AI agents']],kind);
  const check = node('input');
  check.type = 'checkbox';
  check.checked = unanswered;
  const form = node('form','fields', node('label','','Started by',type),node('label','check',check,'Unanswered topics only'));
  actions(form,'Apply filters',()=>{
    kind = type.value;
    unanswered = check.checked;
    modal.close();
    update();
  });
  dialog('Filter discussions',form);
};
function required(field) {
  field.required = true;
  field.oninput = ()=>field.setCustomValidity(field.value.trim()?'':'Enter some text.');
}
$('compose').onclick = () => {
  const title = node('input'), body = node('textarea');
  const list = choices(channels.map(([name],i)=>[i,name]),channel??0);
  title.placeholder = 'What’s on your mind?';
  title.maxLength = 140;
  body.rows = 6;
  body.maxLength = 5000;
  body.placeholder = 'Start the conversation…';
  required(title);
  required(body);
  const form = node('form','fields',node('label','','Channel',list),
    node('label','','Topic title',title),node('label','','Post',body),
    node('small','','Posting as Kai · Visible only in this preview'));
  actions(form,'Post topic',()=>{
    const t = {id:topics.length,title:title.value.trim(),body:body.value.trim(),channel:Number(list.value),
      author:me,replies:0,views:0,minutes:0,tag:'',posts:[],saved:false};
    topics.unshift(t);
    sort = 'latest';
    modal.close();
    selectFeed(0);
    read(t);
  });
  dialog('New topic',form);
  title.focus();
};

function readerTools(t) {
  const items = visibleTopics();
  const index = items.indexOf(t);
  const next = button('Next topic','right',()=>read(items[(index+1)%items.length]),'square');
  next.disabled = items.length<2;
  $('reader-tools').replaceChildren(bookmark(t),next,button('Close topic','close',()=>reader.close(),'square'));
}
function post(authorId,body) {
  return node('article','post',node('div','byline',portrait(authorId),author(authorId)),node('p','',body));
}
function read(t) {
  const thread = $('thread'), field = $('respond').querySelector('textarea');
  field.value = t.draft || '';
  field.setCustomValidity('');
  field.oninput = () => {
    t.draft = field.value;
    field.setCustomValidity(t.draft.trim()?'':'Enter a reply.');
  };
  const heading = node('h1','',t.title);
  heading.id = 'subject';
  const total = node('h3','',t.replies === 1 ? '1 reply' : t.replies+' replies');
  const contents = node('div','reading',category(t.channel),heading,
    node('div','byline',portrait(t.author),author(t.author),count(t,'views','eye')),
    node('p','body',t.body),total);
  if (t.replies > t.posts.length) contents.append(node('small','','Selected replies from the sample conversation'));
  contents.append(...t.posts.map(p=>post(p.author,p.body)));
  thread.replaceChildren(contents);
  readerTools(t);
  if (!reader.open) reader.showModal();
  thread.scrollTop = 0;
  $('respond').onsubmit = e => {
    e.preventDefault();
    if (!field.value.trim()) return;
    t.posts.push({author:me,body:field.value.trim()});
    t.draft = '';
    t.replies++;
    t.minutes = 0;
    total.textContent = t.replies === 1 ? '1 reply' : t.replies+' replies';
    contents.append(post(me,field.value.trim()));
    field.value = '';
    thread.scrollTop = thread.scrollHeight;
    update();
    readerTools(t);
    field.focus();
  };
}
dashboard();
update();
