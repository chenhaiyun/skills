# Building a preview site for files

How to build a web page that lists files of mixed types (html, md, pdf, office, images, video) as cards with covers, opens each in a preview page, searches them, and sits behind a password, in any project. This skill's own site follows every rule here, so its code is the worked example: paths below are relative to the skill folder (`web/`, `infra/`). Read the function a rule names before writing your own; copy it when the stack matches (Node.js, no framework). Two pieces are shown below as readable code because they are the hardest to get right: `safeKey` and the cover script, which the source keeps minified inside a template string. When a copy here and the source differ, the source is right.

Most rules come from a bug this site shipped and fixed. Each carries its reason, so you can judge a case it doesn't cover.

Contents:

- Shape
- Untrusted content
- Covers: the cover is the page
- Preview page
- Serving the bytes
- Login
- Hosting on AWS
- Checking it in a browser

## Shape

| Route | What it returns |
|---|---|
| `/` | The list page: a search box, filters, a grid of cards that pages in as you scroll (`listPage`, `web/pages.mjs`) |
| `/view/<key>` | The preview page: title, description, download and full-screen buttons, the preview area, details (`viewPage`) |
| `/files/<key>` | The file's own bytes with its Content-Type; `?render=md` returns the md rendered as a standalone page (`file`, `web/app.mjs`) |
| `/api/search` | Matching entries and filter counts, as JSON |
| `/login`, `/static/…`, `POST /logout`, `/favicon.ico` | The routes that skip the session check |

Keep `pages.mjs` pure (data in, HTML string out) and inject the storage as a `store` object (`createApp`, `web/app.mjs`; `createS3Store`, `web/store.mjs`). Then every page and route is unit-tested with a fake store, and the same app runs locally against real data.

## Untrusted content

Treat every file you preview as **untrusted**: agents download pages and scripts, and a preview that runs them with the site's origin hands them the session and the API.

- Serve html, svg and rendered md with `Content-Security-Policy: sandbox allow-scripts allow-popups allow-forms allow-modals; frame-ancestors 'self'` (`SANDBOX_CSP`, `web/util.mjs`). The CSP sandbox gives the document an opaque origin even when it is opened directly, outside any iframe. Rendered md needs this too: markdown passes raw HTML through, `<script>` included. `frame-ancestors 'self'` matters because the cookie is `SameSite=None` (below): without it, another site could frame an archived page with the user's session.
- Give the preview iframe the same flags as its `sandbox` attribute, and keep `allow-same-origin` out: together with `allow-scripts` it lets the framed page act as the site. PDFs are the exception: Chrome won't show a PDF in a sandboxed iframe, and the PDF viewer doesn't run page scripts.
- The site's own pages get their own CSP (`PAGE_CSP`): `script-src 'self' 'unsafe-inline'`, and `img-src`, `media-src` and `frame-src` each allow self plus the storage host (`https://*.amazonaws.com`). The storage host is there because videos and big files are 302s to presigned storage URLs (see **Serving the bytes**); leave it out of `img-src` and a 12 MB PNG won't show.
- Escape every value from the index, attributes included (`esc`). Archived content appears only inside sandboxed frames, never spliced into the site's HTML.
- A sandboxed page loading `./img.png` next to itself sends a cross-site request, so the session cookie must be `SameSite=None`. That has two consequences. No GET route may change state. POSTs from another site are refused by checking `Sec-Fetch-Site` (`route`).
- Turn URL paths into storage keys with `safeKey`: decode once, allow only known prefixes, reject `.`, `..`, empty segments, backslashes and control characters. "Once" means the router hands it the still-encoded `url.pathname`; a framework that gives you a decoded path makes a second decode a double decode. Build URLs with `keyPath`, which encodes each segment, so relative links inside an html file still resolve.

  ```js
  export function safeKey(rawTail, prefixes = ['files/', 'previews/']) {
    let key;
    try {
      key = decodeURIComponent(rawTail); // the one decode; a bad escape such as %zz is a 404, not a 500
    } catch {
      return null;
    }
    if (!prefixes.some((p) => key.startsWith(p))) return null;
    if (/[\x00-\x1f\x7f\\]/.test(key)) return null; // control characters and backslashes
    if (key.split('/').some((s) => s === '' || s === '.' || s === '..')) return null;
    return key;
  }
  export const keyPath = (key) => key.split('/').map(encodeURIComponent).join('/');
  ```

## Covers: the cover is the page

A card's cover shows what the preview page will show. A text excerpt laid out like a page looks nothing like the real thing. On this site, saved web pages showed their nav text ("Skip to main content"), and designed reports lost their visuals.

- Image: `<img loading="lazy">`. Video: `<video muted preload="metadata" src="…#t=1">` with a play mark and the duration from `loadedmetadata`.
- html and md: an iframe of the same URL the preview page opens, laid out at a desktop width and scaled down to the card (`coverFrame` and the list script in `web/pages.mjs`):
  - Lay it out at 1280 px for html and 960 px for md. A `ResizeObserver` sets `--s` to cover width / layout width. The iframe gets `width` from the layout, `height: calc(100% / var(--s))` and `transform: scale(var(--s))` from the top-left corner.
  - Make it `inert` with `pointer-events: none`, so a click lands on the card link, and nothing inside can take focus.
  - The cover's sandbox is tighter than the preview's. html gets `allow-scripts` only, so it can't open popups, submit forms or show dialogs from the list. md gets an empty sandbox: rendered md reads fine without script, so a `<script>` inside it never runs on the list.
  - Files over a size cap (2 MB here, `RENDER_MAX`) get an extension cover instead: the extension in big letters (`PDF`) plus the file name.
- pdf and office: page 1 as a picture, made in a separate process where the files are produced and stored next to the file; the extension cover until there is one. Here the watcher on the dev machine, which already makes the office previews with LibreOffice, runs `pdftoppm -jpeg -scale-to 800 -f 1 -l 1 -singlefile` (office files from their PDF preview) and stores `previews/<machine><path>.jpg`, about 25 KB (`pdfCover`, `lib/media.mjs`). The card shows it as a sheet on the type's tint: a portrait page at 70% width from its top, a slide whole (`cover` in `web/pages.mjs`). Filling the card instead cut "MingfeiQ" on a 16:9 title slide down to "ngfeiQ". Don't run it inside the site on request: the site then needs poppler wherever it runs, and a Lambda function has none. Rendering the PDF with pdf.js inside the site's own page parses untrusted input with the site's origin. pdf.js has shipped exactly that hole: CVE-2024-4367 ran a malicious PDF's script in the hosting page (pdfjs-dist 4.1.392 and earlier).
- Load frames only near the screen. An `IntersectionObserver` with `rootMargin: '1500px 0px'` creates a new iframe when the card comes near and removes it (`replaceChildren()`) when it leaves. With 200+ cards, a long scroll then keeps 10 to 15 pages alive. Creating a new iframe each time also keeps re-pointed frames out of the list page's back history.
- When the list resets (a new search), disconnect both observers before clearing the grid.

The cover, readable (the source is the list script in `listPage`, `web/pages.mjs`). The card is `<a class="card" href="/view/…"><div class="cover"><div class="shot"></div></div>…</a>`, so a click on the inert cover lands on the link; `fr` is what `coverFrame` returns, `{ src, sandbox, width }`, plus a `title`:

```css
.cover{position:relative;aspect-ratio:4/3;overflow:hidden}
.shot{position:absolute;inset:0}
.shot iframe{position:absolute;left:0;top:0;border:0;background:#fff;pointer-events:none;
  height:calc(100% / var(--s,1));transform:scale(var(--s,1));transform-origin:0 0}
```

```js
const fit = new ResizeObserver((entries) => {
  for (const e of entries) e.target.style.setProperty('--s', String(e.contentRect.width / Number(e.target.dataset.w)));
});
const frames = new WeakMap(); // cover element -> fr
const near = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const shot = e.target.querySelector('.shot');
    if (e.isIntersecting && !shot.firstChild) {
      const fr = frames.get(e.target);
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', fr.sandbox); // 'allow-scripts' for html, '' for md
      f.inert = true;
      f.title = fr.title;
      f.style.width = fr.width + 'px'; // 1280 for html, 960 for md
      f.src = fr.src;
      shot.append(f);
    } else if (!e.isIntersecting) shot.replaceChildren(); // frees the page
  }
}, { rootMargin: '1500px 0px' });

function frameCover(cover, fr) {
  cover.dataset.w = fr.width;
  frames.set(cover, fr);
  fit.observe(cover);
  near.observe(cover);
}

// a new search: fit.disconnect(); near.disconnect(); grid.replaceChildren();
```

## Preview page

| Type | Preview |
|---|---|
| html | iframe of `/files/<key>`, sandboxed |
| md | iframe of `/files/<key>?render=md`, sandboxed. Strip YAML front matter first, but only when the first line after `---` looks like `key:` (`FRONT_MATTER`, `web/app.mjs`): an md that opens with a `---` rule keeps its first section |
| pdf | iframe of `/files/<key>`, no sandbox attribute |
| pptx, docx, xlsx | iframe of a PDF made ahead of time with LibreOffice (`soffice --headless --convert-to pdf`); a download link when there is none |
| image | `<img>` |
| video | `<video controls preload="metadata">` |
| anything else | a line saying it can't be previewed, with a download link |

**Full screen**: a button next to download puts the preview area itself (`.stage`) full screen with the Fullscreen API (`FULL_SCREEN`, `web/pages.mjs`). Esc leaves; the browser handles that.

- Leave the button out when there is nothing to preview. Keep it `hidden` until a script sees `document.fullscreenEnabled`: iPhone Safari can't put an element full screen, and a dead button is worse than none.
- After `requestFullscreen()` resolves, focus the iframe or video inside. Otherwise focus stays on the button behind the full-screen layer: arrow keys scroll the hidden page, and space presses the button again.
- CSS: `.stage:fullscreen iframe{height:100%}` (the browser already sizes the element to the screen), and black behind images and video.

## Serving the bytes

- The client goes away all the time: covers are dropped as they scroll off, so their `/files` requests are cancelled mid-flight. Any route that opens a storage body must close it when the client is gone, or that body keeps its pooled socket. The AWS SDK pools 50 sockets; after 50 leaks, every S3 call in that warm function hangs and the site stops answering. The fix (`file`, `web/app.mjs`):

  ```js
  const obj = await store.get(k, v);
  if (res.destroyed) return obj.body.destroy?.(); // pipeline() would throw without touching the body
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': obj.size, 'X-Content-Type-Options': 'nosniff', ...csp });
  if (req.method === 'HEAD') { obj.body.destroy?.(); return res.end(); }
  await pipeline(obj.body, res).catch((err) => {
    if (err.code === 'ERR_STREAM_PREMATURE_CLOSE' && res.destroyed) return; // left mid-copy: pipeline closed the body
    throw err;
  });
  ```

  Test it with a slow fake store and an `AbortController`: abort once before `get` resolves and once mid-copy, then assert both bodies were destroyed (`tests/web.test.mjs`).
- Send videos, and files over 10 MB, as a 302 to a presigned storage URL valid for 5 minutes. The storage then handles range requests (seeking) and big transfers, and the function never streams them.
  - The redirect drops `SANDBOX_CSP` and `nosniff`. That is safe here only because the storage host is another origin than the site, and `RENDER_MAX` (2 MB) is below the redirect threshold, so no framed cover is ever redirected. Serving files from a path on the site's own domain (a CloudFront behaviour, say) would run a redirected 15 MB html unsandboxed as the site.
- Serve the Content-Type from the extension (unknown ones as `application/octet-stream`) with `nosniff`, so the browser never guesses a file into a page.

## Login

One shared password and a signed cookie, no user table (`web/auth.mjs`):

- The server holds only a scrypt hash (`scrypt:<saltHex>:<hashHex>`), passed in an environment variable. The cookie value is `<expiry>.<hmac>`, keyed by an HMAC of that hash, so changing the password logs everyone out and no second secret is stored.
- A wrong password waits 1 s before the answer. 10 failures from one IP in 15 minutes get a 429; past 100 failures across all clients, every wrong answer waits 5 s. The counts live in memory, per function instance.
- The IP is the last `X-Forwarded-For` hop (`clientIp`): the endpoint in front adds it, and earlier hops are whatever the client sent. Taking the first hop lets a client pick a new IP for every guess.
- The `next` parameter after login resolves to a same-origin path only (`safeNext`).
- The person who chooses the password types it in: at least 12 characters, entered at the deploy prompt in a terminal or passed as `--password-file <file>`, never as an argument or in a chat message.

## Hosting on AWS

A Lambda Web Function plus a versioned S3 bucket, one CloudFormation stack (`infra/template.yaml`, deployed by `artifacts deploy`). Creating it costs money, so confirm with the user first. Facts checked against the AWS docs (the service launched in October 2026):

- The server listens on `AWS_LAMBDA_HTTP_ENDPOINT` (`host:port`), and `AWS_LAMBDA_NODEJS_ENTRYPOINT` names the entry file. Any plain `node:http` server works unchanged. Run this one locally against the real bucket with `BUCKET=<bucket> PASSWORD_HASH=<scrypt hash> node web/index.js` (it listens on 127.0.0.1:8767 unless `AWS_LAMBDA_HTTP_ENDPOINT` says otherwise).
- The endpoint uses `AuthType: ApplicationManaged`: the app checks its own login, and the endpoint lets every request through to it.
- The code zip has to be in a versioned bucket, because the revision names the zip by its version id. The bucket has to exist before the zip can be uploaded, so the deploy runs in two passes. The first creates the bucket and the empty function. Then the zip is uploaded, and the second pass creates the revision and the endpoint from the zip's version id.
- Lambda reads the zip as the `lambda.amazonaws.com` service principal when the revision is created. The bucket policy grants that principal `s3:GetObject` and `s3:GetObjectVersion` on the zip, with conditions `aws:SourceAccount` (this account) and `aws:SourceArn` like `arn:aws:lambda:<region>:<account>:web-function/<stack>/revision/*`. The revision resource has `DependsOn` on the bucket policy. Without either, pass 2 fails with "Lambda service principal ... does not have s3:GetObject".
- The request timeout defaults to 30 s. An older local AWS CLI may lack the `lambda-web` commands; CloudFormation doesn't need them.

## Checking it in a browser

Unit tests don't show whether a cover matches its page. Run the site locally against real data, drive headless Chrome over the DevTools protocol, and look at screenshots:

- Take viewport-only screenshots. With `captureBeyondViewport` or a clip, Chrome leaves cross-origin iframes (every sandboxed cover) blank, which looks like a broken cover.
- Click with `Input.dispatchMouseEvent` (press, then release). It counts as a user gesture, so `requestFullscreen()` works; `el.click()` inside `Runtime.evaluate` does not. Headless full screen is about 800 × 490. Esc can't be sent to the browser chrome, so leave full screen with `document.exitFullscreen()` and check the layout comes back.
- Check each of these:
  - A cover next to its preview page: is it the same page?
  - Every type's preview, at desktop and at 390 px wide.
  - Scroll the whole list three times, counting the live cover frames in the page and the server's open storage sockets (`ss -tnp`). Both should stay flat.
