#!/usr/bin/env node
// artifacts: archive agent artifacts to S3, then search and preview them on the web.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CONFIG_PATH, HOME, RUNTIME_DIR, installRoots, loadConfig, readConfig, writeConfig } from "../lib/config.mjs";
import { hasPicture } from "../lib/media.mjs";
import { classify, fileKey, holdsSecret, machineName, notMadeHere, notWhatItSays, viewUrl, walk } from "../lib/rules.mjs";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVICE = "artifacts";
const PLIST = path.join(HOME, "Library", "LaunchAgents", "com.mingfeiq.artifacts.plist");
const UNIT = path.join(HOME, ".config", "systemd", "user", `${SERVICE}.service`);
const BIN_LINK = path.join(HOME, ".local", "bin", "artifacts");

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const die = (m) => {
  console.error(`artifacts: ${m}`);
  process.exit(1);
};

// AWS modules load lazily so `--help` and the pure commands work before `npm ci`.
async function aws(region) {
  const { clients, requireStack } = await import("../lib/aws.mjs");
  return { ...clients(region), requireStack };
}

function defaultRegion() {
  if (process.env.AWS_REGION) return process.env.AWS_REGION;
  try {
    const r = execFileSync("aws", ["configure", "get", "region"], { encoding: "utf8" }).trim();
    if (r) return r;
  } catch {
    // aws cli absent or no region configured: fall through to the explicit error below
  }
  return die("no AWS region: pass --region or set one with `aws configure set region <region>`");
}

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) die(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) die(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

// ---------- deploy ----------

async function hashSitePassword(pw) {
  if (pw.length < 12) die("the password needs at least 12 characters");
  const { hashPassword } = await import("../web/auth.mjs");
  return hashPassword(pw);
}

async function askPassword() {
  if (!process.stdin.isTTY) die("first deploy needs a site password: pass --password-file <file>");
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const write = rl._writeToOutput.bind(rl);
  let muted = false;
  rl._writeToOutput = (s) => (muted ? undefined : write(s));
  const ask = (q) => new Promise((res) => {
    muted = false;
    rl.question(q, res);
    muted = true;
  });
  const a = await ask("网站登录密码：");
  process.stdout.write("\n");
  const b = await ask("再输一次：");
  process.stdout.write("\n");
  rl.close();
  if (a !== b) die("the two passwords differ");
  return a;
}

function cfnDeploy(stack, region, params) {
  // The values (the password hash, the session key) go in a file only this user can read, not on the
  // command line, where any user on the machine sees them in `ps`.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), ".artifacts-deploy-"));
  const file = path.join(dir, "parameters.json");
  let r;
  // Ctrl-C reaches aws and us alike; with a listener Node waits for spawnSync to return, so `finally` still
  // removes the file (without one it would exit at once and leave it behind)
  const keep = () => {};
  process.on("SIGINT", keep);
  process.on("SIGTERM", keep);
  try {
    fs.writeFileSync(file, JSON.stringify(Object.entries(params).map(([k, v]) => `${k}=${v}`)), { mode: 0o600 });
    r = spawnSync("aws", [
      "cloudformation", "deploy", "--region", region, "--stack-name", stack,
      "--template-file", path.join(SKILL_DIR, "infra", "template.yaml"),
      "--capabilities", "CAPABILITY_IAM", "--no-fail-on-empty-changeset",
      ...(Object.keys(params).length ? ["--parameter-overrides", `file://${file}`] : []),
    ], { stdio: "inherit" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    process.off("SIGINT", keep);
    process.off("SIGTERM", keep);
  }
  if (r.error) die(`aws: ${r.error.message}`);
  if (r.signal) die(`aws stopped by ${r.signal}; nothing was left in ${os.tmpdir()}`);
  if (r.status !== 0) die(`stack ${stack} failed to deploy; its failed events:
  aws cloudformation describe-stack-events --region ${region} --stack-name ${stack} --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" --output text`);
}

/** Hash of the web sources; the zip is rebuilt and re-uploaded only when it changes. */
function webSourceHash() {
  const h = createHash("sha256");
  const files = [path.join(SKILL_DIR, "lib", "search.mjs")];
  const addDir = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.name === "node_modules") continue;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) addDir(p);
      else files.push(p);
    }
  };
  addDir(path.join(SKILL_DIR, "web"));
  for (const f of files) h.update(path.relative(SKILL_DIR, f)).update("\0").update(fs.readFileSync(f));
  return h.digest("hex");
}

async function uploadWebCode(s3, bucket) {
  const { HeadObjectCommand, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const source = webSourceHash();
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: "code/web.zip" }));
    if (head.Metadata?.["source-sha256"] === source) {
      log("web code unchanged; reusing code/web.zip");
      return head.VersionId;
    }
  } catch (e) {
    if (e.name !== "NotFound") throw e;
  }
  const build = fs.mkdtempSync(path.join(os.tmpdir(), ".artifacts-build-"));
  try {
    fs.cpSync(path.join(SKILL_DIR, "web"), path.join(build, "web"), {
      recursive: true, filter: (src) => !src.split(path.sep).includes("node_modules"),
    });
    fs.mkdirSync(path.join(build, "lib"));
    fs.copyFileSync(path.join(SKILL_DIR, "lib", "search.mjs"), path.join(build, "lib", "search.mjs"));
    log("installing web dependencies");
    sh("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund", "--no-update-notifier", "--loglevel=error"], { cwd: path.join(build, "web") });
    const zip = path.join(build, "web.zip");
    sh("zip", ["-qr", zip, "web", "lib"], { cwd: build });
    const r = await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: "code/web.zip", Body: fs.readFileSync(zip),
      ContentType: "application/zip", Metadata: { "source-sha256": source },
    }));
    log(`uploaded code/web.zip (${(fs.statSync(zip).size / 1e6).toFixed(1)} MB)`);
    return r.VersionId;
  } finally {
    fs.rmSync(build, { recursive: true, force: true });
  }
}

async function cmdDeploy(args) {
  const { values } = parseArgs({ args, options: { region: { type: "string" }, stack: { type: "string" }, "password-file": { type: "string" } } });
  const cfg = readConfig() ?? {};
  const region = values.region ?? cfg.region ?? defaultRegion();
  const stack = values.stack ?? cfg.stack ?? "artifacts";
  const { cfn, s3 } = await aws(region);
  const { stackOutputs } = await import("../lib/aws.mjs");
  const before = await stackOutputs(cfn, stack);
  if (before?.status === "ROLLBACK_COMPLETE") {
    die(`stack ${stack} failed to create (ROLLBACK_COMPLETE). See its events, delete it with
  aws cloudformation delete-stack --region ${region} --stack-name ${stack}
and if the bucket artifacts-<account>-${region} was left behind (it is retained), delete it when empty, then deploy again.`);
  }

  const params = {};
  if (values["password-file"]) params.PasswordHash = await hashSitePassword(fs.readFileSync(values["password-file"], "utf8").replace(/\r?\n$/, ""));
  else if (!before) params.PasswordHash = await hashSitePassword(await askPassword());
  // A new session key with every new password (that logs every session out), and for a stack deployed
  // before the key existed; otherwise CloudFormation keeps the one it has.
  if (params.PasswordHash || !before?.parameters?.includes("SessionKey")) {
    const { newSessionKey } = await import("../web/auth.mjs");
    params.SessionKey = newSessionKey();
  }

  let bucket = before?.BucketName;
  if (!bucket) {
    log(`creating stack ${stack} in ${region} (pass 1: bucket and roles)`);
    cfnDeploy(stack, region, params);
    bucket = (await stackOutputs(cfn, stack)).BucketName;
  }
  const version = await uploadWebCode(s3, bucket);
  log(`deploying the web function (pass 2)`);
  cfnDeploy(stack, region, { ...params, CodeVersion: version });
  const out = await stackOutputs(cfn, stack);
  console.log(`\n网站地址：${out.Url}\nbucket：${out.BucketName}\n其它机器的写入权限 policy：${out.WriterPolicyArn}`);
}

// ---------- install / uninstall ----------

/** Copy this folder (minus node_modules and tests) to RUNTIME_DIR and install its dependencies there. */
function copyRuntime() {
  fs.rmSync(RUNTIME_DIR, { recursive: true, force: true });
  fs.cpSync(SKILL_DIR, RUNTIME_DIR, {
    recursive: true,
    filter: (src) => {
      const top = path.relative(SKILL_DIR, src).split(path.sep);
      return !top.includes("node_modules") && top[0] !== "tests";
    },
  });
  // ~/.local/bin/artifacts links here; a plugin folder may not keep the execute bit
  fs.chmodSync(path.join(RUNTIME_DIR, "bin", "artifacts.mjs"), 0o755);
  log(`installing dependencies in ${RUNTIME_DIR}`);
  sh("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund", "--no-update-notifier", "--loglevel=error"], { cwd: RUNTIME_DIR });
}

/**
 * The service and the `artifacts` link run the copy in RUNTIME_DIR. deploy and install refresh that
 * copy from this folder and rerun there. Other commands run in place when this folder has its
 * node_modules (a dev checkout), else from the copy (a plugin folder has no node_modules).
 */
function relaunch(cmd, args) {
  if (path.resolve(SKILL_DIR) === path.resolve(RUNTIME_DIR)) return;
  if (cmd === "deploy" || cmd === "install") copyRuntime();
  else if (fs.existsSync(path.join(SKILL_DIR, "node_modules"))) return;
  else if (!fs.existsSync(path.join(RUNTIME_DIR, "node_modules"))) die("not installed on this machine; run: node <skill>/bin/artifacts.mjs install");
  const r = spawnSync(process.execPath, [path.join(RUNTIME_DIR, "bin", "artifacts.mjs"), cmd, ...args], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

function lingering() {
  const r = spawnSync("loginctl", ["show-user", os.userInfo().username, "-p", "Linger", "--value"], { encoding: "utf8" });
  return r.stdout?.trim() === "yes";
}

function writeService() {
  const node = process.execPath;
  const entry = path.join(RUNTIME_DIR, "bin", "artifacts.mjs");
  const envPath = process.env.PATH;
  const passEnv = ["AWS_PROFILE", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE"].filter((k) => process.env[k]);
  if (process.platform === "darwin") {
    const x = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const env = [["PATH", envPath], ...passEnv.map((k) => [k, process.env[k]])]
      .map(([k, v]) => `      <key>${k}</key><string>${x(v)}</string>`).join("\n");
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    fs.writeFileSync(PLIST, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key><string>com.mingfeiq.artifacts</string>
    <key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(entry)}</string><string>watch</string></array>
    <key>EnvironmentVariables</key>
    <dict>
${env}
    </dict>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><true/>
    <key>StandardOutPath</key><string>${x(HOME)}/Library/Logs/artifacts.log</string>
    <key>StandardErrorPath</key><string>${x(HOME)}/Library/Logs/artifacts.log</string>
  </dict>
</plist>
`);
    const uid = process.getuid();
    spawnSync("launchctl", ["bootout", `gui/${uid}`, PLIST], { stdio: "ignore" });
    // bootout returns before the job is gone; bootstrap fails with "5: Input/output error" until it is
    for (let i = 0; spawnSync("launchctl", ["print", `gui/${uid}/com.mingfeiq.artifacts`], { stdio: "ignore" }).status === 0; i++) {
      if (i === 50) die("launchctl: the old artifacts job did not stop");
      spawnSync("sleep", ["0.2"]);
    }
    sh("launchctl", ["bootstrap", `gui/${uid}`, PLIST]);
    return `launchd（日志：~/Library/Logs/artifacts.log）`;
  }
  const env = [`Environment=PATH=${envPath}`, ...passEnv.map((k) => `Environment=${k}=${process.env[k]}`)].join("\n");
  fs.mkdirSync(path.dirname(UNIT), { recursive: true });
  fs.writeFileSync(UNIT, `[Unit]
Description=artifacts: archive agent artifacts to S3

[Service]
ExecStart=${node} ${entry} watch
Restart=always
RestartSec=10
${env}

[Install]
WantedBy=default.target
`);
  sh("systemctl", ["--user", "daemon-reload"]);
  sh("systemctl", ["--user", "enable", SERVICE]);
  sh("systemctl", ["--user", "restart", SERVICE]);
  // Without linger, user services stop at logout and don't start at boot.
  if (!lingering()) {
    const r = spawnSync("loginctl", ["enable-linger", os.userInfo().username], { stdio: "inherit" });
    if (r.status !== 0 || !lingering()) {
      console.log(`注意：没能打开 linger，退出登录后服务会停。请运行：sudo loginctl enable-linger ${os.userInfo().username}`);
    }
  }
  return `systemd user service（日志：journalctl --user -u ${SERVICE} -f）`;
}

async function checkAccess(region, stack, machine) {
  const { s3, cfn, requireStack } = await aws(region);
  const out = await requireStack(cfn, stack, region);
  const { updateIndex } = await import("../lib/index-store.mjs");
  try {
    // A real conditional write of this machine's index proves it can archive (and creates the index).
    await updateIndex(s3, out.BucketName, machine, () => {});
  } catch (e) {
    if (e.name !== "AccessDenied" && e.$metadata?.httpStatusCode !== 403) throw e;
    die(`this machine cannot write to s3://${out.BucketName} (${e.message}).
Attach the writer policy to this machine's role or user, for example:
  aws iam attach-role-policy --role-name <role> --policy-arn ${out.WriterPolicyArn}
  aws iam attach-user-policy --user-name <user> --policy-arn ${out.WriterPolicyArn}
then run artifacts install again.`);
  }
  return out;
}

async function cmdInstall(args) {
  const { values } = parseArgs({ args, options: {
    region: { type: "string" }, stack: { type: "string" }, machine: { type: "string" }, root: { type: "string", multiple: true },
  } });
  const prev = readConfig() ?? {};
  const region = values.region ?? prev.region ?? defaultRegion();
  const stack = values.stack ?? prev.stack ?? "artifacts";
  const machine = machineName(values.machine ?? prev.machine ?? os.hostname().split(".")[0]);
  const extra = (values.root ?? []).map((r) => ({ path: path.resolve(r.replace(/^~(?=\/|$)/, HOME)) }));
  const roots = installRoots(prev.roots, extra);

  const out = await checkAccess(region, stack, machine);
  writeConfig({ ...prev, stack, region, machine, roots, since: prev.since ?? new Date().toISOString() });

  fs.mkdirSync(path.dirname(BIN_LINK), { recursive: true });
  fs.rmSync(BIN_LINK, { force: true });
  fs.symlinkSync(path.join(RUNTIME_DIR, "bin", "artifacts.mjs"), BIN_LINK);
  const how = writeService();

  console.log(`\n已安装。机器名：${machine}
监控目录：\n${roots.map((r) => `  ${r.path}${r.depth === 0 ? "（只看这一层）" : ""}`).join("\n")}
后台服务：${how}
网站地址：${out.Url ?? "（还没部署 web function，运行 artifacts deploy）"}
配置文件：${CONFIG_PATH}`);
  if (!(process.env.PATH ?? "").split(":").includes(path.dirname(BIN_LINK))) {
    console.log(`提示：${path.dirname(BIN_LINK)} 不在 PATH 里，加进去后才能直接用 artifacts 命令。`);
  }
}

function cmdUninstall() {
  if (process.platform === "darwin") {
    spawnSync("launchctl", ["bootout", `gui/${process.getuid()}`, PLIST], { stdio: "ignore" });
    fs.rmSync(PLIST, { force: true });
  } else {
    spawnSync("systemctl", ["--user", "disable", "--now", SERVICE], { stdio: "inherit" });
    fs.rmSync(UNIT, { force: true });
    spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
  }
  fs.rmSync(BIN_LINK, { force: true });
  console.log(`后台服务已停止并删除。S3 里的数据和 ${CONFIG_PATH} 都保留。`);
}

// ---------- the commands that use the archive ----------

// toldAgeMs: how far back session logs count for "told to the user" (a day; backfill uses its --days)
async function session({ toldAgeMs } = {}) {
  const cfg = loadConfig();
  const a = await aws(cfg.region);
  const out = await a.requireStack(a.cfn, cfg.stack, cfg.region);
  const { Pipeline } = await import("../lib/pipeline.mjs");
  const { Told } = await import("../lib/told.mjs");
  const told = new Told({ maxAgeMs: toldAgeMs, log });
  const pipeline = new Pipeline({ s3: a.s3, bedrock: a.bedrock, bucket: out.BucketName, machine: cfg.machine, model: cfg.model, region: cfg.region, roots: cfg.roots, told, log });
  return { cfg, ...a, out, pipeline, told };
}

async function cmdWatch() {
  const { cfg, pipeline, told } = await session();
  const { runWatcher } = await import("../lib/watch.mjs");
  // Files told while the watcher was down are still told: look back to the last upload, at least a day.
  const lastUpload = Math.max(0, ...Object.values(await pipeline.entries()).map((e) => Date.parse(e.uploaded) || 0));
  const sinceMs = Date.parse(cfg.since);
  told.maxAgeMs = Math.max(told.maxAgeMs, Math.min(Date.now() - lastUpload, Date.now() - sinceMs) + 3600e3);
  log(`artifacts watcher on ${cfg.machine}, archiving files modified since ${cfg.since}`);
  await runWatcher({ pipeline, roots: cfg.roots, sinceMs, log });
  // Versions past the retention go now and then once a day. A failed run is retried the next day.
  const { KEEP_DAYS } = await import("../lib/purge.mjs");
  const expire = () => pipeline.expire().then(
    (r) => log(`expiry: ${r.deleted} version(s) older than ${KEEP_DAYS} days deleted, ${r.removed} entr${r.removed === 1 ? "y" : "ies"} removed`),
    (e) => log(`expiry failed: ${e.message}`),
  );
  await expire();
  setInterval(expire, 86400e3);
}

async function cmdStatus() {
  const cfg = readConfig();
  if (!cfg) die(`not installed on this machine; run: artifacts install`);
  let state = "unknown";
  if (process.platform === "darwin") {
    state = spawnSync("launchctl", ["print", `gui/${process.getuid()}/com.mingfeiq.artifacts`], { stdio: "ignore" }).status === 0 ? "running" : "not running";
  } else {
    state = spawnSync("systemctl", ["--user", "is-active", SERVICE], { encoding: "utf8" }).stdout.trim() || "unknown";
    if (!lingering()) state += "（linger 没开，退出登录后会停：sudo loginctl enable-linger " + os.userInfo().username + "）";
  }
  const { pipeline, out } = await session();
  const { KEEP_DAYS } = await import("../lib/purge.mjs");
  const items = Object.values(await pipeline.entries());
  const withErrors = items.filter((e) => e.errors?.length);
  console.log(`机器名：${cfg.machine}
后台服务：${state}
网站地址：${out.Url ?? "（web function 未部署）"}
本机已归档：${items.length} 个文件${withErrors.length ? `，其中 ${withErrors.length} 个有派生步骤失败（网页上能看到原因）` : ""}
监控目录：${cfg.roots.map((r) => r.path).join("，")}
从这个时间开始收：${cfg.since}
保留期：每个版本归档满 ${KEEP_DAYS} 天自动删除`);
}

async function cmdBackfill(args) {
  const { values } = parseArgs({ args, options: { days: { type: "string", default: "30" }, yes: { type: "boolean", default: false } } });
  const days = Number(values.days);
  if (!(days > 0)) die("--days must be a positive number");
  const sinceMs = Date.now() - days * 86400e3;
  const { cfg, pipeline, told } = await session({ toldAgeMs: days * 86400e3 });
  const { gitInfo } = await import("../lib/git.mjs");
  const { sha256 } = await import("../lib/pipeline.mjs");
  const known = await pipeline.entries();
  const shas = new Set(Object.values(known).map((e) => e.sha256));
  const todo = [];
  const skipped = {};
  const skip = (k) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  await told.refresh({ force: true });
  const NOT_TOLD = "agent 没跟用户提过的";
  const QUIET = "quiet"; // skipped without being counted, as before: tracked by git, not our own file
  // The same checks, in the same order, as pipeline.process. Returns why f is skipped, or adds it to todo.
  const check = async (f) => {
    const prev = known[f.path];
    // process() archives only our own regular files, so only those count here (/tmp is shared)
    const st = await fs.promises.lstat(f.path).catch(() => null);
    if (!st?.isFile() || (process.getuid && st.uid !== process.getuid())) return QUIET;
    if (await pipeline.forgotten(f.path)) return "用 forget 删掉过的";
    const inPage = !prev && (await pipeline.pages.has(f.path));
    if (!prev && !inPage && !told.has(f.path)) return NOT_TOLD;
    const git = await gitInfo(f.path);
    if (git.tracked) return QUIET;
    const kind = classify(f.path);
    const why = await notMadeHere(f.path, kind.type, { inRepo: Boolean(git.repo), roots: cfg.roots });
    if (why) return why.startsWith("saved") ? "抓下来的网页" : "项目副本里的文件";
    if (await notWhatItSays(f.path, kind)) return "内容和扩展名对不上的";
    if (await holdsSecret(f.path, kind.ext)) return "像是含有密钥的";
    if (kind.type === "video" && (await hasPicture(f.path).catch(() => true)) === false) return "只有声音的视频";
    const sha = await sha256(f.path);
    if (!prev && !inPage && shas.has(sha)) return "内容和别的文件重复";
    shas.add(sha);
    pipeline.pages.add(f.path, kind.type);
    todo.push(f);
    return null;
  };
  const files = [];
  for (const root of cfg.roots) {
    for await (const f of walk(root, sinceMs)) {
      const prev = known[f.path];
      if (!(prev && prev.size === f.stats.size && prev.mtime === new Date(f.stats.mtimeMs).toISOString())) files.push(f);
    }
  }
  // Pages first, so the files a page about to be archived shows are let in too. A page can show another
  // page (an iframe), so pages not told get looked at again while that lets more in.
  const isPage = (f) => ["html", "md"].includes(classify(f.path).type);
  let left = files.filter(isPage);
  for (let n = Infinity; left.length && left.length < n; ) {
    n = left.length;
    const again = [];
    for (const f of left) {
      const why = await check(f);
      if (why === NOT_TOLD) again.push(f);
      else if (why && why !== QUIET) skip(why);
    }
    left = again;
  }
  for (const f of left) skip(NOT_TOLD);
  for (const f of files.filter((f) => !isPage(f))) {
    const why = await check(f);
    if (why && why !== QUIET) skip(why);
  }
  const byType = {};
  let bytes = 0;
  for (const f of todo) {
    const t = classify(f.path).type;
    byType[t] = (byType[t] ?? 0) + 1;
    bytes += f.stats.size;
  }
  console.log(`最近 ${days} 天有 ${todo.length} 个文件待补传，共 ${(bytes / 1e6).toFixed(1)} MB：${Object.entries(byType).map(([t, n]) => `${t} ${n}`).join("，") || "无"}`);
  if (Object.keys(skipped).length) console.log(`不收：${Object.entries(skipped).map(([k, n]) => `${k} ${n}`).join("，")}`);
  if (!values.yes) {
    console.log("确认后加 --yes 再跑一次就开始上传。");
    return;
  }
  let i = 0;
  for (const f of todo) {
    i++;
    const r = await pipeline.process(f.path, { sinceMs });
    log(`[${i}/${todo.length}] ${r}: ${f.path}`);
  }
}

async function cmdUpload(files) {
  if (!files.length) die("usage: artifacts upload <file>...");
  const { pipeline, out, cfg } = await session();
  const { REDONE } = await import("../lib/pipeline.mjs");
  for (const f of files) {
    const abs = path.resolve(f);
    const r = await pipeline.process(abs, { force: true });
    const archived = (await pipeline.entries())[abs];
    const redone = archived?.errors?.length ? `，仍有报错：${archived.errors.join("；")}` : "";
    const how = r === "uploaded" ? "" : r === REDONE ? `（内容没变，补做了${["pdf", "office"].includes(archived?.type) ? "封面、" : ""}描述等没完成的步骤${redone}）` : `（${r.replace(/^skip: /, "")}，已归档）`;
    console.log(archived ? `${abs}${how}\n  ${viewUrl(out.Url, fileKey(cfg.machine, abs))}` : `${r}: ${abs}`);
  }
}

async function cmdForget(files) {
  if (!files.length) die("usage: artifacts forget <file>...");
  const abs = files.map((f) => path.resolve(f));
  for (const p of abs) if (fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) die(`${p} is a folder; pass its files, e.g. artifacts forget ${p}/*`);
  const { pipeline } = await session();
  const { removed, deleted } = await pipeline.forget(abs);
  console.log(`已从归档删除 ${removed} 个文件（共 ${deleted} 个版本），以后不再收这 ${abs.length} 个路径；要收回来用 artifacts upload。`);
}

async function cmdNote(args) {
  const [file, ...words] = args;
  if (!file || !words.length) die('usage: artifacts note <file> "说明"');
  const abs = path.resolve(file);
  const { pipeline } = await session();
  if (!(await pipeline.entries())[abs]) die(`${abs} is not archived yet; run: artifacts upload ${abs}`);
  await pipeline.save(abs, (e) => { e.note = words.join(" "); });
  console.log(`已记下：${abs}`);
}

async function cmdSearch(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    project: { type: "string" }, machine: { type: "string" }, type: { type: "string" }, json: { type: "boolean" }, limit: { type: "string", default: "20" },
  } });
  const { s3, out } = await session();
  const { readAllIndexes } = await import("../lib/index-store.mjs");
  const { mergeIndexes, search } = await import("../lib/search.mjs");
  const r = search(mergeIndexes(await readAllIndexes(s3, out.BucketName)), {
    q: positionals.join(" "), project: values.project, machine: values.machine, type: values.type, limit: Number(values.limit),
  });
  if (values.json) {
    console.log(JSON.stringify({ total: r.total, items: r.items.map((e) => ({ ...e, url: viewUrl(out.Url, e.key) })) }, null, 2));
    return;
  }
  console.log(`共 ${r.total} 个结果${r.total > r.items.length ? `，显示前 ${r.items.length} 个` : ""}`);
  for (const e of r.items) {
    console.log(`\n${e.title || e.name}  [${e.type}] ${e.project ?? ""} · ${e.machine} · ${e.mtime.slice(0, 10)}`);
    if (e.description) console.log(`  ${e.description}`);
    console.log(`  ${e.path}\n  ${viewUrl(out.Url, e.key)}`);
  }
}

async function cmdUrl(args) {
  if (!args[0]) die("usage: artifacts url <file>");
  const abs = path.resolve(args[0]);
  const { pipeline, out, cfg } = await session();
  if (!(await pipeline.entries())[abs]) die(`${abs} is not archived yet; run: artifacts upload ${abs}`);
  console.log(viewUrl(out.Url, fileKey(cfg.machine, abs)));
}

const HELP = `artifacts: archive agent artifacts to S3, then search and preview them on the web

  artifacts deploy [--region R] [--stack artifacts] [--password-file F]   once per account
  artifacts install [--machine NAME] [--root DIR]... [--region R] [--stack S]   once per machine
  artifacts status
  artifacts backfill [--days 30] [--yes]
  artifacts upload <file>...
  artifacts forget <file>...   delete from the archive, and don't archive again
  artifacts note <file> <text>
  artifacts search <words> [--project P] [--machine M] [--type T] [--json]
  artifacts url <file>
  artifacts watch        (the background service runs this)
  artifacts uninstall`;

const [cmd, ...rest] = process.argv.slice(2);
const commands = {
  deploy: cmdDeploy, install: cmdInstall, uninstall: cmdUninstall, status: cmdStatus, watch: cmdWatch,
  backfill: cmdBackfill, upload: cmdUpload, forget: cmdForget, note: cmdNote, search: cmdSearch, url: cmdUrl,
};
if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
  console.log(HELP);
} else if (!commands[cmd]) {
  die(`unknown command ${cmd}\n\n${HELP}`);
} else {
  relaunch(cmd, rest);
  try {
    await commands[cmd](rest);
  } catch (e) {
    die(e.message);
  }
}
