---
name: artifacts
description: Archive of every agent artifact (md, html, pdf, pptx, docx, xlsx, images, videos) the user's dev machines produce, auto-uploaded to S3 with a generated description and searchable and previewable on a password-protected web page. Use it to find an artifact from an earlier session ("找一下上周那个架构图", "之前做的那个 PPT 在哪"), to give the user a preview link for a file you just made, to add a note to an archived file, or to set the archive up on an AWS account or a new machine. Also use it to build or fix a page elsewhere that lists and previews files of mixed types ("给这些报告和视频做个预览页", a gallery, a file browser); it carries the method this site was built with (page covers, sandboxing, full screen, login and Lambda hosting).
---

# artifacts

On each installed machine a background watcher uploads new and changed artifacts on its own: files git doesn't track under `~/.t3/worktrees`, `~/.t3/scratch`, `~/.codex/worktrees`, `/tmp` and the top level of `~`, once an agent has told the user about them. Telling means writing the file's path, or its folder's path, in a reply to the user, or writing the file with a file-writing tool (Write, Edit, apply_patch). So name each deliverable's path when you hand it over; a file only a script wrote and you never named isn't archived (debug screenshots, render frames, scratch notes stay out). Images an archived html or md page loads by relative path (`<img src="img/a.png">`, `![](shots/b.png)`) count as told too, so the page shows them on the site; files it only links to don't. It also skips web pages saved from a site, files in a project or skill copy outside git, and files whose content is already archived under another path. Each entry records the session's human prompt and a Bedrock-written title, description and tags, so plain-language searches hit.

Only what an agent made belongs in the archive. Put anything you download or scrape (web pages, images, PDFs, READMEs, datasets) in a directory whose name starts with `.`, such as `.ref/` in your work folder (in a git repo, also add it to `$(git rev-parse --git-path info/exclude)` so it isn't committed): the watcher skips those, and it can't tell a downloaded image from one you made.

The CLI is `artifacts` (installed to `~/.local/bin`). If it is missing, the machine isn't set up: see **Setting up**.

## Finding an earlier artifact

```bash
artifacts search 架构图 shop               # every word must match somewhere
artifacts search 成本 --type html --project shop --json
```

Searches cover all machines and match name, title, description, tags, note, the original prompt and the start of the text. Reply with the title, one line on what it is, and its preview link. Types: `md html pdf office image video`.

## Handing over a file you just made

Give the user its preview link next to the local path:

```bash
artifacts upload <file>   # archives it now and prints the preview link; on an entry with errors, tries the failed steps again
```

`artifacts url <file>` prints the link of a file that is already archived. When you know something the description can't see (what the file is for, which version is final), record it: `artifacts note <file> "终版，发给客户的那份"`.

## Removing a file from the archive

Every version is deleted 60 days after it was archived; a file still being changed keeps its newer versions. When the user asks to remove something sooner, run `artifacts forget <file>...` (ask first: it deletes every version). It also records the path so the file is never archived again, even when someone names it later; `artifacts upload <file>` takes it back. Deleting the S3 objects by hand doesn't do that, and the next time the path is named the file comes back.

## Setting up

Each step is idempotent; rerun it to update.

1. **Once per AWS account**: `artifacts deploy --region <region>` (from the skill folder: `node <skill>/bin/artifacts.mjs deploy`). It creates one versioned S3 bucket and one Lambda Web Function with CloudFormation, and asks for the site password the first time. Creating AWS resources costs money, so confirm with the user before the first deploy.
2. **Once per machine**: `node <skill>/bin/artifacts.mjs install [--machine <short name>] [--root <extra dir>]`. It needs Node.js 22+, git, and AWS credentials that can use the stack. If write access is denied, it prints the writer policy ARN to attach; attaching IAM policies is the user's call.
3. Optional, to archive older files: `artifacts backfill --days 30` lists the count and size; after the user agrees, rerun it with `--yes`.

When updating an account deployed before forget existed, run `artifacts deploy` before reinstalling the machines: the writer policy needs its delete permission, or forget and the expiry remove entries but leave the objects.

`artifacts status` shows the service state, site URL and counts. Logs: `journalctl --user -u artifacts -f` (Linux) or `~/Library/Logs/artifacts.log` (macOS). Office previews need LibreOffice with Impress, Writer and Calc (`soffice`), pdf and office covers need poppler (`pdftoppm`: `poppler-utils`, or `brew install poppler`), and video descriptions need `ffmpeg`. When one is missing, the file is still archived and the entry shows the error.

`artifacts status` still says `active` when the watcher has run out of inotify watches on Linux. If the log says `cannot watch more directories (ENOSPC)`, every directory the watcher reached after that is unwatched, along with everything under it, including directories that already existed when it started. Raising the limit needs sudo, so ask the user first: `echo 'fs.inotify.max_user_watches = 1048576' | sudo tee /etc/sysctl.d/60-inotify-watches.conf && sudo sysctl --system`, then `systemctl --user restart artifacts`. After the restart the log shows `watching <root>` for each root and no `cannot watch` line, and the catch-up archives missed files told in the last day; run `artifacts upload <file>` for older ones.

## Building a preview site like this one

Before you build or change any page that lists and previews files, here or in another project, read `references/preview-site.md`.

Design and data format: `docs/specs/artifacts.md` in the source repo (github.com/tyyzqmf/skills).
