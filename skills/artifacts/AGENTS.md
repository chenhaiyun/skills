# artifacts: developer notes

Paths are relative to this skill's folder. The design and data format are in `../../docs/specs/artifacts.md`; keep it in step with the code.

- Node.js 24, ESM, no build step. `bin/artifacts.mjs` is the CLI; `lib/` is shared by the CLI and the watcher; `web/` is the Lambda Web Function. `lib/search.mjs` is the one module both sides use; `artifacts deploy` copies it into the web zip next to `web/`.
- Modules that are unit-tested import no AWS SDK at the top level, or take the client as an argument. `npm ci` here, then `node --test` (it finds `tests/*.test.mjs`) (the repo's `scripts/check.py` runs the same).
- `artifacts install` copies this folder to `~/.local/share/artifacts` and runs `npm ci` there, so the service keeps working when the plugin cache moves. After changing the code, rerun `node bin/artifacts.mjs install` to restart the service on the new code, and `node bin/artifacts.mjs deploy` when `web/` or `lib/search.mjs` changed (it reuploads only when their hash changes; each upload makes a new Web Function revision).
- Our own scratch files live in dot directories (`/tmp/.artifacts-*`), which the watcher ignores. Keep it that way, or the watcher archives its own previews.
- Each machine writes only `index/<machine>.json`, always with an `If-Match` / `If-None-Match` conditional PUT (`lib/index-store.mjs`). Never add a shared index file.
- Web Function facts (Oct 2026 launch, verified against the AWS docs): the server listens on `AWS_LAMBDA_HTTP_ENDPOINT` (`host:port`), the entry is set with `AWS_LAMBDA_NODEJS_ENTRYPOINT`, the code zip must sit in a versioned bucket, the request timeout defaults to 30 s. The local AWS CLI may predate the `lambda-web` commands; CloudFormation doesn't need them.
