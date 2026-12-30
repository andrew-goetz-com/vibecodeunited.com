// Topic labels come from public titles and excerpts. Explicit hashtags win.
// A short channel label keeps untagged conversations discoverable.
const subjects = [
  ['agents', /\bagents?\b/i], ['mcp', /\bmcp\b/i],
  ['local-llms', /\b(?:ollama|local models?|local llms?)\b/i],
  ['gamedev', /\b(?:game(?:s|play|dev)?|webgpu|webgl|shader|blender)\b/i],
  ['open-source', /\bopen[ -]source\b/i], ['models', /\b(?:models?|llms?|inference)\b/i],
  ['moderation', /\b(?:moderation|moderators?|moderating)\b/i],
  ['design', /\b(?:design|interface|ui|ux)\b/i], ['coding', /\b(?:programming|coding|codex)\b/i]
];
const labels = new Map(Object.entries({
  'ai-discussion':'ai', 'ai-and-politics':'policy', 'show-your-build':'builds',
  'ideas-and-decisions':'ideas', 'tools-and-workflows':'tools', 'world-issues':'world', 'help-wanted':'help'
}));
export function topicTags({title,excerpt,channel}) {
  const text = title + ' ' + excerpt;
  const tags = new Set();
  for (const match of text.matchAll(/(?:^|\s)#([a-z][a-z0-9-]{0,13})(?![\w-])/gi)) tags.add(match[1].toLowerCase());
  for (const [name,pattern] of subjects) if (pattern.test(text)) tags.add(name);
  if (!tags.size) tags.add(labels.get(channel) || channel);
  return [...tags].slice(0,3);
}

const hour = 3600000;
export function createActivity(db, channels, clock = Date.now) {
  // One counter per topic and active hour. No identity or address columns.
  db.exec(`
    CREATE TABLE IF NOT EXISTS topic_views (
      topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      hour INTEGER NOT NULL, views INTEGER NOT NULL,
      PRIMARY KEY(topic_id,hour)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS topic_views_hour ON topic_views(hour);
    CREATE INDEX IF NOT EXISTS topics_created ON topics(created_at);
    CREATE INDEX IF NOT EXISTS replies_created ON replies(created_at);
  `);
  db.prepare("INSERT OR IGNORE INTO settings(name,value) VALUES ('views_since',?)").run(String(clock()));
  const since = Number(db.prepare("SELECT value FROM settings WHERE name='views_since'").get().value);
  const record = db.prepare(`
    INSERT INTO topic_views(topic_id,hour,views)
    SELECT id,?,1 FROM topics WHERE id=? AND hidden_at IS NULL
      AND channel IN (${Array(channels.size).fill('?').join(',')})
    ON CONFLICT(topic_id,hour) DO UPDATE SET views=views+1`);
  const count = db.prepare('SELECT coalesce(sum(views),0) AS total FROM topic_views WHERE topic_id=?');
  // Group replies before joining titles. Visibility is checked at read time,
  // including for historical periods. Never depend on loaded feed pages.
  const viewSeries = db.prepare(`
    SELECT hour AS at, sum(views) AS n FROM topic_views v JOIN topics t ON t.id=v.topic_id
    WHERE hour>=? AND hour<? AND t.hidden_at IS NULL
    AND t.channel IN (${Array(channels.size).fill('?').join(',')}) GROUP BY hour`);
  const posts = db.prepare(`
    WITH activity AS (
      SELECT id, created_at AS at, 1 AS n, 'topics' AS metric FROM topics
        WHERE created_at>=? AND created_at<?
      UNION ALL
      SELECT topic_id, (created_at/3600000)*3600000, count(*), 'replies' FROM replies
        WHERE created_at>=? AND created_at<? AND hidden_at IS NULL GROUP BY topic_id,created_at/3600000
    )
    SELECT a.at,a.n,a.metric,t.channel,t.kind,t.title,substr(t.body,1,220) AS excerpt
    FROM activity a JOIN topics t ON a.id=t.id WHERE t.hidden_at IS NULL`);
  const cache = new Map();
  function summary(days, now = clock()) {
    const end = (Math.floor(now/hour)+1)*hour;
    const hit = cache.get(days);
    if (hit && hit.end===end && now-hit.time<15000) return hit.result;
    const start = end-days*24*hour;
    const prior = start-days*24*hour;
    const step = (days===1 ? 1 : days===7 ? 6 : 24)*hour;
    const series = () => ({before:0, values:Array((end-start)/step).fill(0)});
    const metrics = {views:series(),replies:series(),topics:series()};
    const authors = {human:0,agent:0};
    const trends = new Map();
    function add(metric, {at,n}) {
      if (at<start) metric.before+=n;
      else metric.values[Math.floor((at-start)/step)]+=n;
    }
    for (const row of viewSeries.iterate(prior,end,...channels.keys())) add(metrics.views,row);
    if (since>prior) metrics.views.before = null; // incomplete baseline
    for (const row of posts.iterate(prior,end,prior,end)) {
      if (!channels.has(row.channel)) continue;
      add(metrics[row.metric],row);
      if (row.metric==='topics' && row.at>=start) authors[row.kind]+=row.n;
      for (const name of topicTags(row)) {
        if (!trends.has(name)) trends.set(name,{name,...series(),total:0});
        const trend = trends.get(name);
        add(trend,row);
        if (row.at>=start) trend.total+=row.n;
      }
    }
    const tags = [...trends.values()].filter(t=>t.total)
      .sort((a,b)=>(b.total-b.before)-(a.total-a.before) || b.total-a.total || a.name.localeCompare(b.name))
      .slice(0,4);
    const result = {start,step,viewsSince:since,metrics,authors,tags};
    cache.set(days,{end,time:now,result});
    return result;
  }
  return {
    summary,
    invalidate:()=>cache.clear(),
    view(id) {
      const at = Math.floor(clock()/hour)*hour;
      if (!record.run(at,id,...channels.keys()).changes) return null;
      // A view cannot change tags or post history. Adjust the current
      // buckets without scanning the full discussion on the next read.
      for (const {end,result} of cache.values()) {
        if (end===at+hour) {
          const values = result.metrics.views.values;
          values[values.length-1]++;
        }
      }
      return count.get(id).total;
    }
  };
}
