// HTML pages. Pure: takes data, returns strings. Every value from the index is escaped; archived content never
// appears in these pages, only in sandboxed iframes (see SANDBOX in util.mjs).
// The look follows the MingfeiQ brand (skills/brand/tokens/tokens.json): its neutrals, the 松烟 green and the
// Space Grotesk / Inter / JetBrains Mono fonts, served from /static. Chinese text uses the system's CJK font.
import { agentLabel, esc, fileUrl, formatSize, formatTime, keyPath, markdownUrl, relTime, RENDER_MAX, SANDBOX, TYPE_LABELS, viewUrl } from './util.mjs';

const FONTS = [
  ['Space Grotesk', 700, 'SpaceGrotesk-Bold'],
  ['Space Grotesk', 500, 'SpaceGrotesk-Medium'],
  ['Inter', 400, 'Inter-Regular'],
  ['Inter', 500, 'Inter-Medium'],
  ['Inter', 600, 'Inter-SemiBold'],
  ['JetBrains Mono', 400, 'JetBrainsMono-Regular'],
]
  .map(([family, weight, file]) => `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(/static/fonts/${file}.woff2) format("woff2")}`)
  .join('\n');

const FONT_VARS = `--cjk:"PingFang SC","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei";
  --sans:Inter,var(--cjk),system-ui,sans-serif;--display:"Space Grotesk",var(--cjk),system-ui,sans-serif;
  --mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;`;

const CSS = `${FONTS}
:root{--bg:#F7F8F8;--surface:#fff;--line:#DEE3E1;--tint:#E9EDEC;--fg:#18201D;--muted:#5F736C;
  --brand:#1F4D3F;--brand-50:#EFF3F2;--brand-100:#DDE4E2;--brand-dark:#3F9D80;
  --night:#0F1413;--night-2:#1A211E;--night-line:#333D3A;--night-fg:#ECEEED;--night-muted:#91A19C;--danger:#C4472D;
  ${FONT_VARS}--pad:clamp(20px,5.5vw,80px)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
button,input,select{font:inherit;color:inherit}
[hidden]{display:none!important}
.wrap{max-width:1440px;margin:0 auto;padding-left:var(--pad);padding-right:var(--pad)}
.top{display:flex;align-items:center;gap:16px;height:76px}
.brand{display:flex;align-items:center;gap:12px;font:600 15px/1 var(--sans)}
.brand img{height:22px;display:block}
.brand .sep{width:1px;height:18px;background:var(--line)}
.top form{margin:0 0 0 auto}
.pill{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 16px;border-radius:999px;border:1px solid var(--line);background:var(--surface);font-size:14px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s}
.pill:hover{border-color:var(--brand-100);background:var(--brand-50)}
.pill.solid{background:var(--brand);border-color:var(--brand);color:#fff}
.pill.solid:hover{background:#16362C}
.pill svg{width:14px;height:14px;flex:none}
.hero{padding-top:56px;padding-bottom:64px}
.hero h1{margin:0;max-width:22em;font:700 clamp(32px,4.2vw,58px)/1.16 var(--display);letter-spacing:-.02em}
.hero h1 em{font-style:normal;color:var(--muted)}
.band{background:var(--night);color:var(--night-fg)}
.tiles{display:grid;grid-template-columns:repeat(6,1fr);padding-top:8px;padding-bottom:8px}
.tile{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:10px;padding:28px 22px 30px;border-left:1px solid var(--night-line);transition:background .15s}
.tile:first-child{border-left:0;padding-left:0}
.tile:hover{background:var(--night-2)}
.tile:first-child:hover{background:none}
.tile:focus-visible{outline:2px solid var(--brand-dark);outline-offset:-2px}
.tile .row1{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.tile .name{font:700 22px/1.2 var(--display)}
.tile .n{font:13px var(--mono);color:var(--night-muted)}
.tile .d{font-size:13px;line-height:1.55;color:var(--night-muted)}
.tile:first-child:hover .name,.tile[aria-pressed=true] .name,.tile[aria-pressed=true] .n{color:var(--brand-dark)}
.tile[aria-pressed=true]{box-shadow:inset 0 -3px 0 var(--brand-dark)}
.tools{padding-top:56px}
.count{font:13px var(--mono);color:var(--muted);letter-spacing:.04em;min-height:1.6em}
.count b{color:var(--fg);font-weight:400}
.tools hr{border:0;border-top:1px solid var(--line);margin:18px 0 20px}
.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.sel{position:relative}
.sel select{appearance:none;-webkit-appearance:none;height:34px;max-width:260px;padding:0 34px 0 16px;border-radius:999px;border:1px solid var(--line);background:var(--surface);font-size:14px;cursor:pointer}
.sel select:hover{border-color:var(--brand-100);background:var(--brand-50)}
.sel select.on{border-color:var(--brand);color:var(--brand);background:var(--brand-50)}
.sel::after{content:"";position:absolute;right:15px;top:13px;width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}
.chip{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px 0 16px;border-radius:999px;background:var(--brand);color:#fff;font-size:14px;border:0;cursor:pointer}
.chip span{opacity:.7;font-size:16px;line-height:1}
.search{margin-left:auto;position:relative;flex:0 1 380px;min-width:220px}
.search input{width:100%;height:34px;padding:0 38px 0 16px;border-radius:999px;border:1px solid var(--line);background:var(--surface);font-size:14px;outline:none}
.search input::placeholder{color:#8C928E}
.search input:focus{border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-50)}
.search svg{position:absolute;right:14px;top:10px;width:14px;height:14px;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:56px 40px;padding:40px 0 24px}
.card{display:flex;flex-direction:column;min-width:0}
.meta{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:13px;color:var(--muted);margin-bottom:12px}
.meta .kind{color:var(--fg);font-weight:500}
.cover{position:relative;aspect-ratio:4/3;border-radius:8px;overflow:hidden;background:var(--tint)}
.cover img,.cover video{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s cubic-bezier(.2,.7,.2,1)}
.card:hover .cover img,.card:hover .cover video,.card:hover .shot{transform:scale(1.025)}
.card h3{margin:20px 0 0;font:700 19px/1.35 var(--display);overflow-wrap:anywhere;transition:color .15s}
.card:hover h3{color:var(--brand)}
.card .desc{margin:8px 0 0;color:var(--muted);font-size:14px;line-height:1.65;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.card .ask{margin:12px 0 0;padding-left:12px;border-left:2px solid var(--brand);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card .err{margin:10px 0 0;font-size:13px;color:var(--danger)}
.c-html{background:var(--brand-50)}
.c-md{background:#F3F0E6}
.c-office{background:#E9EEF3}
.c-pdf{background:#F4ECE8}
.shot{position:absolute;inset:0;transition:transform .5s cubic-bezier(.2,.7,.2,1);transform-origin:50% 0}
.shot iframe{position:absolute;left:0;top:0;height:calc(100% / var(--s,1));border:0;background:#fff;transform:scale(var(--s,1));transform-origin:0 0;pointer-events:none}
.ext{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:22px 24px}
.ext .x{font:700 clamp(44px,5vw,72px)/1 var(--display);letter-spacing:-.03em;opacity:.88}
.c-office .ext .x{color:#4B6F8F}
.c-pdf .ext .x{color:#B0674E}
.ext .f{font:12px var(--mono);color:var(--muted);overflow-wrap:anywhere}
.c-video{background:var(--night)}
/* A pdf or office cover: page 1 as a sheet on the type's tint. Portrait pages show their top, slides all of it. */
.cover.page{display:flex;justify-content:center;align-items:flex-start;padding:24px 24px 0}
.cover.page img{width:70%;height:auto;object-fit:contain;background:#fff;border-radius:3px 3px 0 0;box-shadow:0 1px 2px rgba(15,20,19,.08),0 8px 24px rgba(15,20,19,.1);opacity:0}
.cover.page.wide{align-items:center;padding:24px}
.cover.page.wide img{width:auto;max-width:100%;max-height:100%;border-radius:3px}
.cover.page.ready img{opacity:1}
.play{position:absolute;left:18px;bottom:18px;width:44px;height:44px;border-radius:50%;background:rgba(15,20,19,.72);display:grid;place-items:center}
.play::before{content:"";margin-left:3px;border-style:solid;border-width:8px 0 8px 13px;border-color:transparent transparent transparent #fff}
.dur{position:absolute;right:14px;bottom:14px;font:12px var(--mono);color:#fff;background:rgba(15,20,19,.72);padding:2px 8px;border-radius:999px}
@media (min-width:1101px){
  .grid.featured .card:first-child{grid-column:span 2}
  .grid.featured .card:first-child .cover{aspect-ratio:16/8.1}
  .grid.featured .card:first-child h3{font-size:26px}
}
.foot{padding:24px 0 96px;text-align:center;font:13px var(--mono);color:var(--muted)}
.foot a,.empty a{color:var(--brand);text-decoration:underline;text-underline-offset:3px}
.view{padding-top:20px;padding-bottom:96px}
.back{display:inline-flex;align-items:center;gap:6px;font-size:14px;color:var(--muted)}
.back:hover{color:var(--brand)}
.view .meta{margin:40px 0 16px}
.view h1{margin:0;max-width:24em;font:700 clamp(30px,3.6vw,48px)/1.18 var(--display);letter-spacing:-.02em;overflow-wrap:anywhere}
.view .lead{margin:18px 0 0;max-width:46em;font-size:18px;line-height:1.7;color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:28px 0 0}
.actions .pill{max-width:100%;overflow:hidden;text-overflow:ellipsis}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-left:6px}
.tag{font-size:13px;color:var(--muted);padding:4px 12px;border-radius:999px;background:var(--tint)}
.errbox{margin:24px 0 0;padding:12px 16px;border-radius:8px;background:#FBEDEA;color:#9B3622;font-size:14px}
.errbox div+div{margin-top:4px}
.split{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:48px;margin-top:48px;align-items:start}
.stage{border-radius:10px;overflow:hidden;background:var(--surface);border:1px solid var(--line)}
.stage iframe{display:block;width:100%;height:78vh;border:0;background:#fff}
.stage.media{background:var(--tint);border:0;display:grid;place-items:center}
.stage.media img{display:block;max-width:100%;max-height:82vh}
.stage.media video{display:block;width:100%;max-height:82vh;background:#000}
.stage .empty{padding:80px 24px}
.stage:fullscreen{border:0;border-radius:0}
.stage:fullscreen iframe{height:100%}
.stage.media:fullscreen{background:#000}
.stage.media:fullscreen img{max-height:100%}
.stage.media:fullscreen video{height:100%;max-height:none}
aside{position:sticky;top:24px}
aside section{padding:24px 0;border-top:1px solid var(--line)}
aside section:first-child{border-top:0;padding-top:0}
aside h2{margin:0 0 14px;font:13px var(--mono);color:var(--muted);letter-spacing:.04em;font-weight:400}
blockquote{margin:0;font:500 18px/1.6 var(--display);white-space:pre-wrap;overflow-wrap:anywhere;max-height:16em;overflow:auto}
blockquote::before{content:"“";display:block;font:700 44px/.6 var(--display);color:var(--brand);margin:10px 0 8px}
.src{margin:14px 0 0;font-size:13px;color:var(--muted)}
.note{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:10px 20px;font-size:14px}
dt{color:var(--muted)}
dd{margin:0;min-width:0;overflow-wrap:anywhere}
dd.path{font:12.5px/1.6 var(--mono)}
.versions{list-style:none;margin:0;padding:0;font-size:14px}
.versions li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:10px 0;border-top:1px solid var(--line)}
.versions li:first-child{border-top:0;padding-top:0}
.versions .vn{font-weight:600}
.versions .vt{color:var(--muted);font-size:13px}
.versions .va{margin-left:auto;display:flex;gap:12px;font-size:13px}
.versions .va a{color:var(--brand)}
.versions .va a:hover{text-decoration:underline;text-underline-offset:3px}
.versions .cur .vn{color:var(--brand)}
.versions .here{color:var(--muted)}
.empty{padding:96px 0;text-align:center;color:var(--muted)}
.login{min-height:100vh;display:grid;grid-template-columns:1fr 1fr}
.login .l{background:var(--night);color:var(--night-fg);padding:56px var(--pad);display:flex;flex-direction:column;justify-content:space-between;gap:48px}
.login .l img{height:24px;align-self:flex-start}
.login .l h1{margin:0;font:700 clamp(36px,4vw,56px)/1.15 var(--display);letter-spacing:-.02em}
.login .l p{margin:20px 0 0;color:var(--night-muted);font-size:16px;max-width:26em}
.login .r{display:flex;align-items:center;justify-content:center;padding:56px var(--pad)}
.login form{width:100%;max-width:340px}
.login label{display:block;font:13px var(--mono);color:var(--muted);letter-spacing:.04em;margin-bottom:10px}
.login input[type=password]{width:100%;height:44px;padding:0 18px;border-radius:999px;border:1px solid var(--line);background:var(--surface);font-size:15px;outline:none}
.login input[type=password]:focus{border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-50)}
.login .pill{width:100%;justify-content:center;height:44px;margin-top:12px;font-size:15px}
.login .e{color:var(--danger);font-size:13px;margin:10px 0 0 4px}
@media (max-width:1100px){
  .tiles{grid-template-columns:repeat(3,1fr)}
  .tile:nth-child(4){border-left:0;padding-left:0}
  .tile:nth-child(n+4){border-top:1px solid var(--night-line)}
  .grid{grid-template-columns:repeat(2,1fr)}
  .split{grid-template-columns:1fr}
  aside{position:static}
}
@media (max-width:640px){
  .hero{padding-top:32px;padding-bottom:40px}
  .tiles{grid-template-columns:repeat(2,1fr)}
  .tile{padding:20px 14px}
  .tile:nth-child(odd){border-left:0;padding-left:0}
  .tile:nth-child(4){border-left:1px solid var(--night-line);padding-left:14px}
  .tile:nth-child(n+3){border-top:1px solid var(--night-line)}
  .grid{grid-template-columns:1fr;gap:44px}
  .search{flex-basis:100%;margin-left:0}
  .login{grid-template-columns:1fr}
  .login .l{min-height:40vh}
  .stage iframe{height:70vh}
}
`;

// Turns <time datetime> into local wall-clock text in the browser (the function runs in UTC).
const LOCAL_TIME = `<script>{const formatTime=${formatTime.toString()};for(const t of document.querySelectorAll('time[datetime]'))t.textContent=formatTime(t.dateTime)}</script>`;

// Styles of the rendered md page, which is a separate sandboxed document (fonts come from /static, served with CORS).
const MD_CSS = `${FONTS}
:root{${FONT_VARS}}
body{margin:0;padding:24px 40px 48px;font:15px/1.75 var(--sans);color:#18201D;background:#fff;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4{font-family:var(--display);line-height:1.3;margin:1.6em 0 .6em}
h1{font-size:28px;margin-top:.4em}h2{font-size:22px}h3{font-size:18px}
a{color:#1F4D3F}
img{max-width:100%}
code{font:13px var(--mono);background:#F7F8F8;padding:1px 5px;border-radius:4px}
pre{background:#F7F8F8;padding:14px 16px;border-radius:8px;overflow:auto}pre code{padding:0;background:none}
blockquote{margin:0;padding-left:16px;border-left:2px solid #1F4D3F;color:#5F736C}
table{border-collapse:collapse}td,th{border:1px solid #DEE3E1;padding:6px 10px}th{background:#F7F8F8}
hr{border:0;border-top:1px solid #DEE3E1}
`;

/** JSON safe to embed in an inline <script>: no `</script>` or `<!--` can close or confuse it. */
const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const ICON_SEARCH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5"/><path d="m11 11 3.5 3.5"/></svg>';
const ICON_FULL = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4"/></svg>';
const ICON_DOWN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 2v9m-4-4 4 4 4-4M3 14h10"/></svg>';

const HEADER = `<header class="wrap top"><a class="brand" href="/"><img src="/static/logo.svg" alt="MingfeiQ"><span class="sep"></span><span>产物归档</span></a>
<form method="post" action="/logout"><button class="pill">退出</button></form></header>`;

function layout(title, body, { header = true } = {}) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>
${header ? HEADER : ''}
${body}</body></html>`;
}

export function loginPage({ error = '', next = '/' } = {}) {
  return layout(
    '登录 · 产物归档',
    `<div class="login">
<div class="l"><img src="/static/logo-on-dark.svg" alt="MingfeiQ">
<div><h1>产物归档</h1><p>Claude Code、Codex 和 T3 Code 写出的文件，按需求原话归档、预览和搜索。</p></div><span></span></div>
<div class="r"><form method="post" action="/login">
<input type="hidden" name="next" value="${esc(next)}">
<label for="pw">密码</label>
<input id="pw" type="password" name="password" autofocus required autocomplete="current-password">
${error ? `<p class="e">${esc(error)}</p>` : ''}
<button class="pill solid">登录</button>
</form></div>
</div>`,
    { header: false },
  );
}

/** The standalone page for a rendered md. `rendered` is untrusted: serve it only under SANDBOX_CSP. */
export function markdownPage(title, rendered) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${MD_CSS}</style></head><body>
${rendered}</body></html>`;
}

export function notFoundPage(message = '找不到这个页面') {
  return layout('找不到 · 产物归档', `<main class="wrap view"><a class="back" href="/">← 全部产物</a><p class="empty">${esc(message)}</p></main>`);
}

export function errorText(e) {
  if (e == null) return '';
  if (typeof e === 'string') return e;
  const msg = e.message ?? e.error ?? '';
  return e.step ? `${e.step}：${msg}` : String(msg);
}

// One line on each type tile in the dark band.
const TYPE_NOTES = {
  html: '在隔离的框里打开，页面脚本照常运行',
  md: '渲染成排版好的文档',
  image: 'PNG、JPG、SVG 原图',
  office: 'PPT、Word、Excel 转成 PDF 预览',
  pdf: '在浏览器里直接翻页',
  video: 'MP4、MOV，可以拖动进度',
};

/**
 * How a list card shows an md or html: the page the detail view opens, laid out `width` px wide and scaled to the cover.
 * null gives the extension cover. The rendered md needs no script; html keeps its scripts, but no popups, forms or modals.
 */
export function coverFrame(it) {
  if ((it.type !== 'html' && it.type !== 'md') || it.size > RENDER_MAX) return null;
  const src = '/files/' + keyPath(it.key);
  return it.type === 'md' ? { src: src + '?render=md', sandbox: '', width: 960 } : { src, sandbox: 'allow-scripts', width: 1280 };
}

const fn = (name, f) => `const ${name}=${f.toString()};`;

/** machines: how many machines have an index, for the headline. */
export function listPage({ machines = 0 } = {}) {
  const tiles = Object.keys(TYPE_LABELS)
    .map((t) => `<button class="tile" type="button" data-type="${t}" aria-pressed="false"><span class="row1"><span class="name">${esc(TYPE_LABELS[t])}</span><span class="n" data-count="${t}"></span></span><span class="d">${esc(TYPE_NOTES[t])}</span></button>`)
    .join('');
  const script = `
${fn('formatSize', formatSize)}${fn('relTime', relTime)}${fn('keyPath', keyPath)}${fn('errorText', errorText)}${fn('coverFrame', coverFrame)}
const TYPE_LABELS=${scriptJson(TYPE_LABELS)};
const RENDER_MAX=${RENDER_MAX};
const $=(s)=>document.querySelector(s);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const params=new URLSearchParams(location.search);
const form={q:$('#q'),machine:$('#machine'),project:$('#project')};
for(const k in form)form[k].value=params.get(k)||'';
let type=params.get('type')||'';
let offset=0,total=0,seq=0,busy=false;
const ALL={machine:'全部机器',project:'全部项目'};
function fillSelect(name,counts){
  const sel=form[name],cur=sel.value;
  sel.replaceChildren(new Option(ALL[name],''));
  const keys=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]||a.localeCompare(b));
  if(cur&&!(cur in counts))keys.unshift(cur);
  for(const k of keys)sel.add(new Option(k+'（'+(counts[k]||0)+'）',k));
  sel.value=cur;sel.classList.toggle('on',!!cur);
}
function showType(counts){
  for(const b of document.querySelectorAll('.tile')){b.setAttribute('aria-pressed',String(b.dataset.type===type));b.querySelector('.n').textContent=counts?String(counts[b.dataset.type]||0):''}
  const c=$('#chip');c.hidden=!type;c.firstChild.textContent=(TYPE_LABELS[type]||type)+' ';
}
const fit=new ResizeObserver((es)=>{for(const e of es)e.target.style.setProperty('--s',String(e.contentRect.width/Number(e.target.dataset.w)))});
// A framed page is added when its card comes within 1500 px of the screen and removed when it leaves, so a long scroll keeps few pages alive.
// Removing the element frees the page, and a new iframe each time keeps re-pointed frames out of the list page's back history.
const frames=new WeakMap();
const near=new IntersectionObserver((es)=>{for(const e of es){
  const s=e.target.querySelector('.shot'),fr=frames.get(e.target);
  if(e.isIntersecting&&!s.firstChild){
    const f=el('iframe');f.setAttribute('sandbox',fr.sandbox);f.inert=true;f.title=fr.title;f.style.width=fr.width+'px';f.src=fr.src;s.append(f);
  }else if(!e.isIntersecting)s.replaceChildren();
}},{rootMargin:'1500px 0px'});
function cover(it){
  const c=el('div','cover'),src='/files/'+keyPath(it.key);
  if(it.type==='image'){const i=el('img');i.loading='lazy';i.decoding='async';i.alt='';i.src=src;c.append(i);return c}
  if(it.type==='video'){
    c.classList.add('c-video');const v=el('video');v.muted=true;v.preload='metadata';v.playsInline=true;v.src=src+'#t=1';
    const d=el('span','dur');d.hidden=true;
    v.addEventListener('loadedmetadata',()=>{if(isFinite(v.duration)){const s=Math.round(v.duration);d.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');d.hidden=false}});
    c.append(v,el('span','play'),d);return c;
  }
  c.classList.add('c-'+it.type);
  if(it.cover){
    // shown once loaded, when its shape says whether it is a portrait page or a slide; a broken one falls back to the extension
    c.classList.add('page');const i=el('img');i.loading='lazy';i.decoding='async';i.alt='';
    i.onload=()=>c.classList.add('ready',i.naturalWidth>=i.naturalHeight?'wide':'tall');
    i.onerror=()=>{c.classList.remove('page');i.replaceWith(ext(it))};
    i.src='/files/'+keyPath(it.cover);c.append(i);return c;
  }
  const fr=coverFrame(it);
  if(fr){c.dataset.w=fr.width;frames.set(c,{...fr,title:it.name});c.append(el('div','shot'));fit.observe(c);near.observe(c);return c}
  c.append(ext(it));return c;
}
function ext(it){const x=el('div','ext');x.append(el('span','x',(it.name.split('.').pop()||it.type).toUpperCase()),el('span','f',it.name));return x}
function card(it){
  const a=el('a','card');a.href='/view/'+keyPath(it.key);
  const m=el('div','meta');m.append(el('span','kind',TYPE_LABELS[it.type]||it.type),el('span',null,relTime(it.mtime)),el('span',null,it.project||it.machine));
  a.append(m,cover(it),el('h3',null,it.title||it.name));
  if(it.description)a.append(el('p','desc',it.description));
  if(it.prompt)a.append(el('p','ask',it.prompt.replace(/\\s+/g,' ')));
  for(const e of it.errors||[])a.append(el('p','err',errorText(e)));
  return a;
}
function filters(){const q=new URLSearchParams();for(const k in form)if(form[k].value)q.set(k,form[k].value);if(type)q.set('type',type);return q}
async function load(reset){
  if(reset){offset=0;seq++}else if(busy||offset>=total)return;
  const my=seq;busy=true;
  const q=filters();
  if(reset)history.replaceState(null,'',q.size?'?'+q:location.pathname);
  const plain=!q.size;
  q.set('offset',offset);q.set('limit',48);
  try{
    const r=await fetch('/api/search?'+q);
    if(r.status===401){location.href='/login?next='+encodeURIComponent(location.pathname+location.search);return}
    if(!r.ok)throw new Error('HTTP '+r.status);
    const data=await r.json();
    if(my!==seq)return;
    const grid=$('#grid');
    if(reset){fit.disconnect();near.disconnect();grid.replaceChildren();grid.classList.toggle('featured',plain)}
    for(const it of data.items)grid.append(card(it));
    offset+=data.items.length;total=data.total;
    for(const k of ['machine','project'])fillSelect(k,data.facets[k]);
    showType(data.facets.type);
    grid.hidden=!total;$('#empty').hidden=!!total;
    $('#count').replaceChildren(el('b',null,String(total)),plain?' 个产物':' 个匹配');
    $('#foot').textContent=offset<total?'加载中…':'';
  }catch(e){if(my===seq)$('#foot').textContent='加载失败：'+e.message}
  finally{if(my===seq)busy=false}
}
let timer;
form.q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>load(true),250)});
for(const k of ['machine','project'])form[k].addEventListener('change',()=>load(true));
for(const b of document.querySelectorAll('.tile'))b.addEventListener('click',()=>{type=type===b.dataset.type?'':b.dataset.type;showType(null);load(true)});
$('#chip').addEventListener('click',()=>{type='';showType(null);load(true)});
$('#reset').addEventListener('click',(e)=>{e.preventDefault();for(const k in form)form[k].value='';type='';showType(null);load(true)});
new IntersectionObserver((es)=>{if(es[0].isIntersecting&&offset<total)load(false)},{rootMargin:'600px'}).observe($('#foot'));
showType(null);load(true);
`;
  const where = machines > 1 ? `在 ${machines} 台机器上` : '';
  return layout(
    '产物归档',
    `<section class="wrap hero"><h1>Agent ${where}写出的文档、网页、幻灯片和视频，<em>每个都记着当时的需求原话。</em></h1></section>
<section class="band"><div class="wrap tiles">${tiles}</div></section>
<section class="wrap tools">
<div class="count" id="count"></div>
<hr>
<div class="bar">
<button class="chip" id="chip" type="button" hidden>&nbsp;<span aria-label="清除类型">×</span></button>
<label class="sel"><select id="machine" aria-label="机器"><option value="">全部机器</option></select></label>
<label class="sel"><select id="project" aria-label="项目"><option value="">全部项目</option></select></label>
<label class="search"><input id="q" type="search" placeholder="搜索标题、描述、标签、需求原话…" aria-label="搜索" autofocus>${ICON_SEARCH}</label>
</div>
</section>
<main class="wrap"><div id="grid" class="grid"></div><p id="empty" class="empty" hidden>没有找到匹配的产物。<a href="/" id="reset">清除筛选</a></p><div id="foot" class="foot">加载中…</div></main>
<script>${script}</script>`,
  );
}

// PDFs get no sandbox attribute: Chrome refuses to show a PDF in a sandboxed iframe, and PDF scripts run in the viewer.
// Returns the preview area and whether it shows the file (only then can it go full screen).
function stage(entry, versionId, markdownTooLarge) {
  const src = fileUrl(entry.key, versionId);
  const frame = (url, sandbox) => [`<div class="stage"><iframe ${sandbox ? `sandbox="${SANDBOX}" ` : ''}src="${esc(url)}" title="${esc(entry.name)}"></iframe></div>`, true];
  const none = (why) => [`<div class="stage"><p class="empty">${why}，请<a href="${esc(src)}" download>下载</a>查看。</p></div>`, false];
  switch (entry.type) {
    case 'md':
      return markdownTooLarge ? none('文件太大，不在页面里渲染') : frame(markdownUrl(entry.key, versionId), true);
    case 'html':
      return frame(src, true);
    case 'pdf':
      return frame(src, false);
    case 'office':
      return entry.preview ? frame(fileUrl(entry.preview), false) : none('没有 PDF 预览');
    case 'image':
      return [`<div class="stage media"><img src="${esc(src)}" alt="${esc(entry.name)}"></div>`, true];
    case 'video':
      return [`<div class="stage media"><video controls preload="metadata" src="${esc(src)}"></video></div>`, true];
    default:
      return none('不支持预览');
  }
}

// The button stays hidden where the browser can't put an element full screen (iPhone Safari); Esc leaves full screen.
// Focus moves into the preview so arrow keys scroll it and space plays the video, not the page behind.
const FULL_SCREEN = `<script>{const b=document.querySelector('[data-full]');if(b&&document.fullscreenEnabled){b.hidden=false;b.onclick=()=>{const s=document.querySelector('.stage');s.requestFullscreen().then(()=>s.querySelector('iframe,video')?.focus())}}}</script>`;

/**
 * versions: [{versionId, lastModified, size}] newest first. versionId: the version being viewed, or null for the latest.
 * markdownTooLarge: the md is too big to render, so only a download link is shown.
 */
export function viewPage({ entry, versions = [], versionId = null, markdownTooLarge = false, now }) {
  const title = entry.title || entry.name;
  const viewing = versionId ?? versions[0]?.versionId ?? null;
  const meta = [
    `<span class="kind">${esc(TYPE_LABELS[entry.type] ?? entry.type)}</span>`,
    entry.mtime ? `<span>${esc(relTime(entry.mtime, now))}</span>` : '',
    versions.length > 1 ? `<span>${versions.length} 个版本</span>` : '',
  ].join('');
  const details = [
    ['路径', entry.path, 'path'],
    ['机器', entry.machine],
    ['项目', entry.project],
    ['分支', entry.branch],
    ['Agent', agentLabel(entry.agent)],
    ['大小', entry.size != null ? formatSize(entry.size) : ''],
    ['修改时间', entry.mtime ? `<time datetime="${esc(entry.mtime)}">${esc(entry.mtime)}</time>` : '', 'time'],
  ]
    .filter(([, v]) => v)
    .map(([k, v, kind]) => `<dt>${k}</dt><dd${kind === 'path' ? ' class="path"' : ''}>${kind === 'time' ? v : esc(v)}</dd>`)
    .join('');
  const versionList = versions
    .map((v, i) => {
      const cur = v.versionId === viewing;
      const open = cur ? '<span class="here">正在查看</span>' : `<a href="${esc(viewUrl(entry.key, i === 0 ? null : v.versionId))}">查看</a>`;
      return `<li${cur ? ' class="cur"' : ''}><span class="vn">版本 ${versions.length - i}${i === 0 ? '（最新）' : ''}</span><span class="vt"><time datetime="${esc(v.lastModified)}">${esc(v.lastModified)}</time> · ${formatSize(v.size)}</span>
<span class="va">${open}<a href="${esc(fileUrl(entry.key, v.versionId))}" download>下载</a></span></li>`;
    })
    .join('');
  const tags = (entry.tags ?? []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const errors = (entry.errors ?? []).map((e) => `<div>${esc(errorText(e))}</div>`).join('');
  const prompt = entry.prompt
    ? `<section><h2>需求原话</h2><blockquote>${esc(entry.prompt)}</blockquote>${entry.agent ? `<p class="src">${esc(agentLabel(entry.agent))} 会话</p>` : ''}</section>`
    : '';
  const [shown, full] = stage(entry, versionId, markdownTooLarge);
  const body = `<main class="wrap view">
<a class="back" href="/">← 全部产物</a>
<div class="meta">${meta}</div>
<h1>${esc(title)}</h1>
${entry.description ? `<p class="lead">${esc(entry.description)}</p>` : ''}
<div class="actions"><a class="pill solid" href="${esc(fileUrl(entry.key, versionId))}" download="${esc(entry.name)}">${ICON_DOWN}下载 ${esc(entry.name)}</a>${full ? `<button class="pill" type="button" data-full hidden>${ICON_FULL}全屏预览</button>` : ''}${tags ? `<div class="tags">${tags}</div>` : ''}</div>
${errors ? `<div class="errbox">${errors}</div>` : ''}
<div class="split">
${shown}
<aside>
${prompt}
${entry.note ? `<section><h2>补充说明</h2><p class="note">${esc(entry.note)}</p></section>` : ''}
<section><h2>详情</h2><dl>${details}</dl></section>
${versions.length > 1 ? `<section><h2>历史版本</h2><ol class="versions">${versionList}</ol></section>` : ''}
</aside>
</div>
</main>${LOCAL_TIME}${full ? FULL_SCREEN : ''}`;
  return layout(`${title} · 产物归档`, body);
}
