// Entry point of the artifacts Web Function. Lambda runs this file (AWS_LAMBDA_NODEJS_ENTRYPOINT=web/index.js);
// locally: BUCKET=… PASSWORD_HASH=… node web/index.js
import { createServer } from 'node:http';
import { marked } from 'marked';
import { createApp } from './app.mjs';
import { parsePasswordHash } from './auth.mjs';
import { createS3Store } from './store.mjs';

const { BUCKET, PASSWORD_HASH } = process.env;
if (!BUCKET) throw new Error('BUCKET is not set');
parsePasswordHash(PASSWORD_HASH);

const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT || '127.0.0.1:8767';
const i = endpoint.lastIndexOf(':');
const host = endpoint.slice(0, i).replace(/^\[|\]$/g, '');
const port = Number(endpoint.slice(i + 1));

const app = createApp({
  store: createS3Store({ bucket: BUCKET }),
  passwordHash: PASSWORD_HASH,
  renderMarkdown: (text) => marked.parse(text),
});

createServer(app).listen(port, host, () => console.log(`artifacts web listening on ${host}:${port}`));
