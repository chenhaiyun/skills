// HTML pages. Pure: takes data, returns strings. Every value from the index is escaped; archived content never
// appears in these pages, only in sandboxed iframes (see SANDBOX in util.mjs).
import { agentLabel, esc, fileUrl, formatSize, formatTime, keyPath, markdownUrl, relTime, SANDBOX, TYPE_LABELS, viewUrl } from './util.mjs';

const CSS = `
:root{--fg:#1f2328;--muted:#656d76;--line:#e4e7eb;--bg:#f6f7f8;--card:#fff;--accent:#1F4D3F;--warn:#9a3412}
*{box-sizing:border-box}
body{margin:0;font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:var(--fg);background:var(--bg)}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
header{display:flex;align-items:center;gap:16px;padding:10px 20px;background:var(--card);border-bottom:1px solid var(--line)}
header .brand{font-weight:600;color:var(--fg)}
header form{margin-left:auto}
main{max-width:1100px;margin:0 auto;padding:16px 20px 48px}
button,input,select{font:inherit;color:inherit}
button{border:1px solid var(--line);background:var(--card);border-radius:6px;padding:5px 12px;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
button.link{border:0;background:none;color:var(--muted);padding:0}
input,select{border:1px solid var(--line);border-radius:6px;padding:6px 10px;background:var(--card)}
input:focus,select:focus{outline:2px solid color-mix(in srgb,var(--accent) 35%,transparent);border-color:var(--accent)}
.muted{color:var(--muted)}
.tags{display:inline-flex;flex-wrap:wrap;gap:4px}
.tag{font-size:12px;padding:0 6px;border-radius:4px;background:color-mix(in srgb,var(--accent) 9%,#fff);color:var(--accent)}
.err{color:var(--warn);font-size:13px}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.bar input{flex:1;min-width:220px}
.list{background:var(--card);border:1px solid var(--line);border-radius:8px}
.row{display:block;padding:10px 14px;border-top:1px solid var(--line);color:inherit}
.row:first-child{border-top:0}
.row:hover{background:var(--bg);text-decoration:none}
.row .t{font-weight:600;color:var(--fg)}
.row .d{margin:2px 0}
.row .m{font-size:12px;color:var(--muted)}
.foot{text-align:center;padding:14px;color:var(--muted)}
h1{font-size:20px;margin:4px 0 6px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin:12px 0}
.card h2{font-size:13px;color:var(--muted);font-weight:500;margin:0 0 6px}
.prompt{white-space:pre-wrap;margin:0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 16px;margin:0}
dt{color:var(--muted)}
dd{margin:0;word-break:break-all}
.versions{list-style:none;padding:0;margin:0}
.versions li{padding:2px 0}
.versions .cur{font-weight:600}
.preview iframe{width:100%;height:85vh;border:1px solid var(--line);border-radius:8px;background:#fff}
.preview img,.preview video{max-width:100%;border-radius:8px;border:1px solid var(--line);background:#fff}
.login{max-width:320px;margin:15vh auto;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:24px}
.login h1{margin:0 0 14px}
.login input{width:100%;margin-bottom:10px}
.login button{width:100%}
`;

// Turns <time datetime> into local wall-clock text in the browser (the function runs in UTC).
const LOCAL_TIME = `<script>{const formatTime=${formatTime.toString()};for(const t of document.querySelectorAll('time[datetime]'))t.textContent=formatTime(t.dateTime)}</script>`;

// Styles of the rendered md page, which is a separate sandboxed document.
const MD_CSS = `
body{margin:0;padding:8px 28px;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:#1f2328;background:#fff}
a{color:#1F4D3F}
img{max-width:100%}
pre{background:#f6f7f8;padding:10px;border-radius:6px;overflow:auto}
table{border-collapse:collapse}td,th{border:1px solid #e4e7eb;padding:4px 8px}
`;

/** JSON safe to embed in an inline <script>: no `</script>` or `<!--` can close or confuse it. */
const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function layout(title, body, { signedIn = true } = {}) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>
${signedIn ? `<header><a class="brand" href="/">产物归档</a><form method="post" action="/logout"><button class="link">退出</button></form></header>` : ''}
${body}</body></html>`;
}

export function loginPage({ error = '', next = '/' } = {}) {
  return layout(
    '登录 · 产物归档',
    `<form class="login" method="post" action="/login">
<h1>产物归档</h1>
<input type="hidden" name="next" value="${esc(next)}">
<input type="password" name="password" placeholder="密码" autofocus required autocomplete="current-password">
${error ? `<p class="err">${esc(error)}</p>` : ''}
<button class="primary">登录</button>
</form>`,
    { signedIn: false },
  );
}

/** The standalone page for a rendered md. `rendered` is untrusted: serve it only under SANDBOX_CSP. */
export function markdownPage(title, rendered) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${MD_CSS}</style></head><body>
${rendered}</body></html>`;
}

export function notFoundPage(message = '找不到这个页面') {
  return layout('找不到 · 产物归档', `<main><p class="muted">${esc(message)}</p><p><a href="/">回到列表</a></p></main>`);
}

export function errorText(e) {
  if (e == null) return '';
  if (typeof e === 'string') return e;
  const msg = e.message ?? e.error ?? '';
  return e.step ? `${e.step}：${msg}` : String(msg);
}

const fn = (name, f) => `const ${name}=${f.toString()};`;

export function listPage() {
  const script = `
${fn('formatSize', formatSize)}${fn('relTime', relTime)}${fn('keyPath', keyPath)}${fn('errorText', errorText)}
const TYPE_LABELS=${scriptJson(TYPE_LABELS)};
const $=(s)=>document.querySelector(s);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const params=new URLSearchParams(location.search);
const form={q:$('#q'),machine:$('#machine'),project:$('#project'),type:$('#type')};
for(const k in form)form[k].value=params.get(k)||'';
let offset=0,total=0,seq=0,busy=false;
const ALL={machine:'全部机器',project:'全部项目',type:'全部类型'};
function fillSelect(name,counts){
  const sel=form[name],cur=sel.value;
  sel.replaceChildren(new Option(ALL[name],''));
  const keys=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]||a.localeCompare(b));
  if(cur&&!(cur in counts))keys.unshift(cur);
  for(const k of keys)sel.add(new Option((name==='type'?TYPE_LABELS[k]||k:k)+' ('+(counts[k]||0)+')',k));
  sel.value=cur;
}
function row(it){
  const a=el('a','row');a.href='/view/'+keyPath(it.key);
  a.append(el('div','t',it.title||it.name));
  if(it.description)a.append(el('div','d',it.description));
  if(it.tags&&it.tags.length){const t=el('div','tags');for(const g of it.tags)t.append(el('span','tag',g));a.append(t)}
  a.append(el('div','m',[it.project,it.machine,relTime(it.mtime),formatSize(it.size)].filter(Boolean).join(' · ')));
  for(const e of it.errors||[])a.append(el('div','err',errorText(e)));
  return a;
}
async function load(reset){
  if(reset){offset=0;seq++}else if(busy||offset>=total)return;
  const my=seq;busy=true;
  const q=new URLSearchParams();
  for(const k in form)if(form[k].value)q.set(k,form[k].value);
  if(reset)history.replaceState(null,'',q.size?'?'+q:location.pathname);
  q.set('offset',offset);q.set('limit',50);
  try{
    const r=await fetch('/api/search?'+q);
    if(r.status===401){location.href='/login?next='+encodeURIComponent(location.pathname+location.search);return}
    if(!r.ok)throw new Error('HTTP '+r.status);
    const data=await r.json();
    if(my!==seq)return;
    if(reset)$('#list').replaceChildren();
    for(const it of data.items)$('#list').append(row(it));
    offset+=data.items.length;total=data.total;
    for(const k of ['machine','project','type'])fillSelect(k,data.facets[k]);
    $('#list').hidden=!total;
    $('#foot').textContent=total?(offset<total?'加载中…':'共 '+total+' 个'):'没有找到匹配的产物';
  }catch(e){if(my===seq)$('#foot').textContent='加载失败：'+e.message}
  finally{if(my===seq)busy=false}
}
let timer;
form.q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>load(true),250)});
for(const k of ['machine','project','type'])form[k].addEventListener('change',()=>load(true));
new IntersectionObserver((es)=>{if(es[0].isIntersecting&&offset<total)load(false)}).observe($('#foot'));
load(true);
`;
  return layout(
    '产物归档',
    `<main>
<div class="bar"><input id="q" type="search" placeholder="搜索文件名、标题、描述、标签、需求原话…" autofocus>
<select id="machine"><option value="">全部机器</option></select>
<select id="project"><option value="">全部项目</option></select>
<select id="type"><option value="">全部类型</option></select></div>
<div id="list" class="list" hidden></div>
<div id="foot" class="foot">加载中…</div>
</main><script>${script}</script>`,
  );
}

// PDFs get no sandbox attribute: Chrome refuses to show a PDF in a sandboxed iframe, and PDF scripts run in the viewer.
function previewHtml(entry, versionId, markdownTooLarge) {
  const src = fileUrl(entry.key, versionId);
  const sandboxed = (url) => `<iframe sandbox="${SANDBOX}" src="${esc(url)}" title="${esc(entry.name)}"></iframe>`;
  switch (entry.type) {
    case 'md':
      return markdownTooLarge
        ? `<p class="muted">文件太大，不在页面里渲染，请<a href="${esc(src)}" download>下载</a>查看。</p>`
        : sandboxed(markdownUrl(entry.key, versionId));
    case 'html':
      return sandboxed(src);
    case 'pdf':
      return `<iframe src="${esc(src)}" title="${esc(entry.name)}"></iframe>`;
    case 'office':
      return entry.preview
        ? `<iframe src="${esc(fileUrl(entry.preview))}" title="${esc(entry.name)}"></iframe>`
        : `<p class="muted">没有 PDF 预览，请<a href="${esc(src)}" download>下载</a>查看。</p>`;
    case 'image':
      return `<img src="${esc(src)}" alt="${esc(entry.name)}">`;
    case 'video':
      return `<video controls preload="metadata" src="${esc(src)}"></video>`;
    default:
      return `<p class="muted">不支持预览，请<a href="${esc(src)}" download>下载</a>查看。</p>`;
  }
}

/**
 * versions: [{versionId, lastModified, size}] newest first. versionId: the version being viewed, or null for the latest.
 * markdownTooLarge: the md is too big to render, so only a download link is shown.
 */
export function viewPage({ entry, versions = [], versionId = null, markdownTooLarge = false }) {
  const title = entry.title || entry.name;
  const viewing = versionId ?? versions[0]?.versionId ?? null;
  const meta = [
    ['路径', entry.path],
    ['机器', entry.machine],
    ['项目', entry.project],
    ['分支', entry.branch],
    ['Agent', agentLabel(entry.agent)],
    ['大小', entry.size != null ? formatSize(entry.size) : ''],
    ['修改时间', entry.mtime ? `<time datetime="${esc(entry.mtime)}">${esc(entry.mtime)}</time>` : '', true],
  ]
    .filter(([, v]) => v)
    .map(([k, v, raw]) => `<dt>${k}</dt><dd>${raw ? v : esc(v)}</dd>`)
    .join('');
  const versionList = versions
    .map((v, i) => {
      const n = versions.length - i;
      const cur = v.versionId === viewing;
      return `<li${cur ? ' class="cur"' : ''}>版本 ${n}${i === 0 ? '（最新）' : ''} · <time datetime="${esc(v.lastModified)}">${esc(v.lastModified)}</time> · ${formatSize(v.size)}
 · ${cur ? '正在查看' : `<a href="${esc(viewUrl(entry.key, i === 0 ? null : v.versionId))}">查看</a>`} · <a href="${esc(fileUrl(entry.key, v.versionId))}" download>下载</a></li>`;
    })
    .join('');
  const tags = (entry.tags ?? []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const errors = (entry.errors ?? []).map((e) => `<div class="err">${esc(errorText(e))}</div>`).join('');
  const body = `<main>
<h1>${esc(title)}</h1>
${entry.description ? `<p>${esc(entry.description)}</p>` : ''}
${tags ? `<div class="tags">${tags}</div>` : ''}
${errors}
${entry.prompt ? `<div class="card"><h2>需求原话</h2><p class="prompt">${esc(entry.prompt)}</p></div>` : ''}
${entry.note ? `<div class="card"><h2>补充说明</h2><p class="prompt">${esc(entry.note)}</p></div>` : ''}
<div class="card"><dl>${meta}</dl><p style="margin:10px 0 0"><a href="${esc(fileUrl(entry.key, versionId))}" download="${esc(entry.name)}">下载</a></p></div>
${versions.length > 1 ? `<div class="card"><h2>历史版本</h2><ul class="versions">${versionList}</ul></div>` : ''}
<div class="preview">${previewHtml(entry, versionId, markdownTooLarge)}</div>
</main>${LOCAL_TIME}`;
  return layout(`${title} · 产物归档`, body);
}
