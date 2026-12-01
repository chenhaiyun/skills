// Small pure helpers: S3 key safety, URL building, content types, HTML escaping, formatting.

const MIME = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
const VIDEO = new Set(['mp4', 'mov', 'webm']);

export const LARGE_BYTES = 10 * 1024 * 1024;

const ext = (key) => {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

export const contentType = (key) => MIME[ext(key)] ?? 'application/octet-stream';
export const isVideo = (key) => VIDEO.has(ext(key));
export const isMarkdown = (key) => contentType(key).startsWith('text/markdown');
/** Archived types a browser would run script in: always served under SANDBOX_CSP. */
export const isActive = (key) => /^(text\/html|image\/svg\+xml)/.test(contentType(key));

/**
 * Archived content is untrusted (the watcher archives /tmp). html, svg and rendered md get this CSP, which gives the
 * document an opaque origin: its scripts run, but never with the app's origin, cookies or APIs. The preview iframes
 * carry the same flags as their `sandbox` attribute.
 */
export const SANDBOX = 'allow-scripts allow-popups allow-forms allow-modals';
// frame-ancestors: other sites can't frame archived content even though the cookie is SameSite=None
export const SANDBOX_CSP = `sandbox ${SANDBOX}; frame-ancestors 'self'`;

/**
 * The S3 key a `/files/...` (or `/view/...`) URL path tail names, or null when it is not a safe key
 * under one of the allowed prefixes: no `.`/`..`/empty segments, no control characters, valid encoding.
 */
export function safeKey(rawTail, prefixes = ['files/', 'previews/']) {
  let key;
  try {
    key = decodeURIComponent(rawTail);
  } catch {
    return null;
  }
  if (!prefixes.some((p) => key.startsWith(p))) return null;
  if (/[\x00-\x1f\x7f\\]/.test(key)) return null;
  const segments = key.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
  return key;
}

/** The URL path for a key, each segment encoded so relative links inside an html artifact still resolve. */
export const keyPath = (key) => key.split('/').map(encodeURIComponent).join('/');

export const fileUrl = (key, versionId) => `/files/${keyPath(key)}${versionId ? `?v=${encodeURIComponent(versionId)}` : ''}`;
/** Bigger md files are not rendered, and bigger md or html files get the extension cover in the list instead of a framed page. */
export const RENDER_MAX = 2 * 1024 * 1024;

/** The md file rendered as a standalone sandboxed html page; sits next to the md so its relative links resolve. */
export const markdownUrl = (key, versionId) => `/files/${keyPath(key)}?render=md${versionId ? `&v=${encodeURIComponent(versionId)}` : ''}`;
export const viewUrl = (key, versionId) => `/view/${keyPath(key)}${versionId ? `?v=${encodeURIComponent(versionId)}` : ''}`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// formatSize and relTime are also embedded verbatim into the list page's inline script (via toString),
// so they must stay self-contained.
export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' ' + units[i];
}

export function relTime(iso, now) {
  const t = Date.parse(iso);
  if (!t) return '';
  const s = Math.max(0, ((now ?? Date.now()) - t) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  if (s < 30 * 86400) return Math.floor(s / 86400) + ' 天前';
  const d = new Date(t);
  const pad = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

export function formatTime(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const d = new Date(t);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const TYPE_LABELS = { html: '网页', md: 'Markdown', image: '图片', office: 'Office', pdf: 'PDF', video: '视频' };
const AGENT_LABELS = { 'claude-code': 'Claude Code', codex: 'Codex', 't3-code': 'T3 Code' };
export const agentLabel = (a) => (a ? AGENT_LABELS[a] ?? a : '');
