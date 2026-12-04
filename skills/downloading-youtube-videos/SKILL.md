---
name: downloading-youtube-videos
description: Download a YouTube video or extract its audio with yt-dlp and ffmpeg (下载 YouTube 视频、提取或分离音频、转 m4a/mp3), and fix yt-dlp when it fails. Use it whenever the user hands over a youtube.com or youtu.be link to save, wants a video's soundtrack, or yt-dlp errors with "Sign in to confirm you're not a bot", "Signature solving failed", "n challenge solving failed", "Remote component ... was skipped", "Only images are available for download" or "Requested format is not available".
---

# Downloading YouTube videos

yt-dlp downloads, ffmpeg merges and converts. Almost every failure has one of two causes, each with its own fix:

- **Bot check**: YouTube distrusts the network the request comes from. The URL is fine. Where the command runs, or the user's own cookies, fixes it.
- **Solver failure**: yt-dlp can't solve YouTube's JavaScript challenges because the JS runtime or the `yt-dlp-ejs` solver scripts are missing or out of date. Installing or updating fixes it.

Read the error, name which of the two it is, and apply that fix. Retrying other formats or player clients fixes neither.

## 1. Check the setup

```bash
command -v yt-dlp ffmpeg ffprobe deno; yt-dlp --version
```

yt-dlp needs ffmpeg, a JS runtime (deno is the default; node needs `--js-runtimes node`) and the `yt-dlp-ejs` solver scripts. How yt-dlp was installed decides where the solver comes from and how to update. `yt-dlp -U` updates the official binary and, for any other install, prints which tool to update with instead.

| Installed with | Solver scripts | Update |
|---|---|---|
| Homebrew: `brew install yt-dlp ffmpeg` | bundled; brew installs deno too | `brew upgrade yt-dlp` |
| official binary (`yt-dlp`, `yt-dlp_linux`, `yt-dlp_macos` from GitHub releases) | bundled | `yt-dlp -U` |
| pip, pipx, uv | only with the `default` extra: `pipx install "yt-dlp[default]"` or `uv tool install "yt-dlp[default]"` | the same command with `--force` (pipx) or `--upgrade` (uv) |

On Linux without brew, the official binary is the simplest: `curl -fL -o ~/.local/bin/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp && chmod +x ~/.local/bin/yt-dlp` (needs python3), plus deno from https://docs.deno.com/runtime/getting_started/installation/. Plain `pip install` into the system Python fails on recent Debian and Ubuntu (PEP 668, "externally-managed-environment"), which is why pipx or uv.

## 2. Download

Put downloads in a new directory of their own: they are untrusted files. Inside a git repo, use a dot-directory such as `.ref/yt/` and add it to `$(git rev-parse --git-path info/exclude)` so it stays out of commits.

```bash
mkdir -p ~/Downloads/yt && cd ~/Downloads/yt
yt-dlp --no-playlist --no-progress -f "bv*+ba/b" --merge-output-format mp4 \
  --print after_move:filepath "https://www.youtube.com/watch?v=VIDEO_ID"
```

- `--no-playlist`: a `watch?v=...&list=...` link otherwise downloads the whole playlist. Leave it out only when the user asks for the playlist.
- `--print after_move:filepath` prints the final path for the next steps and the report. `--no-progress` keeps the log short.
- Smaller file: add `-S res:720`. Apple-friendly codecs (QuickTime plays AV1 + Opus mp4 without sound): `-S vcodec:h264,acodec:aac`.
- Audio only: `yt-dlp --no-playlist -f ba -x --audio-format m4a --print after_move:filepath URL`. `-x` deletes the downloaded file after converting it, so add `-k` when the user also wants the video, and run it in a directory that doesn't already hold that video.
- Start without cookies. Most networks don't need them.

## 3. Extract audio from a downloaded video

```bash
f="/path/printed/above.mp4"
ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$f"
ffmpeg -v error -n -i "$f" -vn -c:a aac -b:a 160k "${f%.*}.m4a"
```

YouTube audio is usually Opus, which QuickTime and other Apple apps handle poorly, so re-encode it to AAC in an `.m4a`. If ffprobe prints `aac`, copy it instead: `-c:a copy "${f%.*}.m4a"`. Lossless Opus for VLC or IINA: `-c:a copy "${f%.*}.opus"`. MP3 when asked: `-c:a libmp3lame -q:a 2 "${f%.*}.mp3"`.

## 4. Verify before reporting

```bash
ffprobe -v error -show_entries format=duration:stream=codec_name -of compact "$out"
ls -la "$(dirname "$out")"
```

Done means each output has the expected streams, an audio file's duration matches its video's, and no `*.f<id>.mp4`, `*.f<id>.webm` or `*.part` files are left beside it. yt-dlp deletes those parts only after a successful merge, so leftovers mean the download or merge failed. Report the final paths, durations and codecs.

## Troubleshooting

### Bot check: `Sign in to confirm you're not a bot`

YouTube has flagged the network. Cloud and datacenter IPs (EC2 and other servers) get this on every video; VPNs and corporate networks often do. Stop, tell the user the request was blocked, and offer:

1. **Their own computer** on a home or mobile network: the same command usually just works, without cookies.
2. **Their browser's cookies**, only after they say yes: `--cookies-from-browser chrome` (or `safari`, `firefox`). These are the user's login credentials. It works only on the machine where that browser is, can show a Keychain prompt, and the yt-dlp wiki warns that an account used with yt-dlp can be banned, temporarily or permanently, so a throwaway account is safer.
3. **A `cookies.txt` they export themselves**, for a server with no browser: a private window logged into YouTube, exported with a browser extension as the yt-dlp wiki's "Exporting YouTube cookies" section describes, copied over and passed with `--cookies cookies.txt`. Keep it out of git and tell the user where it is.

Keep the traffic on the machine's own network. Switching the exit IP to slip past the check (Tor, VPNs, Cloudflare WARP, proxies) is circumventing YouTube's access control, and on a cloud machine anonymised traffic trips the provider's security monitoring and can get the machine quarantined.

### Solver failure

| Message | Meaning | Fix |
|---|---|---|
| `Remote component challenge solver script (deno) was skipped` | `yt-dlp-ejs` isn't installed | Install it as the setup table says for this install method. A one-off alternative: `--remote-components ejs:github`. |
| `[jsc] ... Error solving ... challenge`, `Signature solving failed`, `n challenge solving failed`, `Only images are available for download` | The solver is older than YouTube's current player, or there is no JS runtime | Check `yt-dlp -v --simulate URL 2>&1 \| grep -E "JS runtimes\|jsc\|Remote component"`, then update yt-dlp. Still failing: the nightly build (`yt-dlp --update-to nightly`, `brew install --HEAD yt-dlp`, `uv tool install --upgrade --prerelease allow "yt-dlp[default]"`, or pipx with `--force --pip-args=--pre`). |
| `Your yt-dlp version ... is older than 90 days` | YouTube changes faster than that | Update first, then read whatever error remains. |
| `Requested format is not available` | Usually formats went missing because of a solver failure above | Fix that, then retry the same command. `-F` lists the formats that really exist before you change `-f`. |

Download for personal use only, and don't redistribute copyrighted content.
