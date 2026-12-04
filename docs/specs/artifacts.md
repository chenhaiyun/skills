# Spec：artifacts，agent 中间产物自动归档、预览、搜索

## 目标

用 Claude Code、Codex、T3 Code 等 agent 干活时，会产生很多中间产物（md、html、pptx、pdf、图片、视频）。它们散落在 worktree、home 和 `/tmp` 里，worktree 一清理就找不回来了。

`artifacts` skill 做三件事：

1. 每台开发机上跑一个后台 watcher，产物一落盘就自动上传到 S3，并保留每个历史版本。
2. 上传时为每个产物生成一段中文描述和几个标签，写清它是什么、是在哪个 agent 会话里因为哪句需求产生的。
3. 一个 Web 页面（Lambda Web Function）可以随时浏览、搜索、预览所有机器的产物。

## 已对齐的决定（2026-11-30）

| # | 决定 |
|---|---|
| 采集 | 每台机器一个常驻 watcher（Linux 用 systemd user service，macOS 用 launchd），不依赖 agent 的 hook，所以脚本生成的文件（ffmpeg 出的 mp4、soffice 出的 pdf）也能收到，只要 agent 跟用户提过（见“只收交付物”）。直接用 `fs.watch`，不给每个文件留状态：Linux 每个目录一个 inotify watch，macOS 每个根目录一个递归 FSEvents watch |
| 收哪些 | 只收 git 没跟踪的文件，包括被 ignore 的和根本不在仓库里的。已提交的文件本来就在 git 里，不重复存 |
| 只收交付物（2026-12-01） | 只收 agent 跟用户提过的文件：回复里写了它或它所在目录的路径，或者用写文件的工具直接写了它。按目录名、文件名猜垃圾挡不干净：最近 10 天的 3,810 个候选里，提到过的只有约 1,000 个，没提到的抽样全是视频抽帧、调试截图、下载的网页和拷贝来的 skill |
| 目录 | 默认盯 `~/.t3/worktrees`、`~/.t3/scratch`（T3 里不选项目开的会话在这里干活）、`~/.codex/worktrees`、`/tmp`（都递归）和 `~`（只看这一层），可以追加。重装时保留已有目录，并补上缺的默认目录（手动从配置里删掉的默认目录也会补回来）。符号链接不跟随 |
| 类型 | md、markdown、html、htm、pdf、pptx、docx、xlsx、png、jpg、jpeg、gif、webp、svg、mp4、mov、webm，单个文件最大 500 MB |
| 描述 | 自动生成：文件内容 + 触发它的那句需求 → Bedrock 小模型 → 标题、1–2 句描述、标签。agent 可以用 `artifacts note` 补充 |
| 图片和视频 | 图片直接给多模态模型看，视频用 ffmpeg 抽 3 帧再看 |
| 搜索 | 关键词搜索：文件名、标题、描述、标签、补充说明、需求原话、正文摘录 |
| 云资源 | 极致精简：1 个 S3 bucket + 1 个 Lambda Web Function，没有 CloudFront，没有数据库。用 CloudFormation 部署 |
| 登录 | Web Function 自己做密码登录和签名 cookie |
| 多机 | 通用 skill，多台开发机同时用。每个账号部署一次，每台机器装一次 |
| 补传 | 装好后可以补传最近 30 天的文件，先报数量和大小，确认后再传 |
| 保留期（2026-12-02） | 每个版本归档满 60 天自动删除，见“删除和过期” |
| 删除（2026-12-02） | `artifacts forget` 删掉归档，并记下以后不再收。只删归档的话，agent 在回复里再提到这个路径，watcher 重启或 `backfill` 时又会把它收回来 |

## 架构

```
开发机 A / B / C（每台一个 watcher）
  │ 1. 发现新文件或改动的文件，过滤规则见下
  │ 2. pptx、docx、xlsx 用 soffice 转出 PDF 预览；pdf 和 office 用 pdftoppm 把第一页转成封面图
  │ 3. 找到产生它的 agent 会话和那句需求
  │ 4. 调 Bedrock 生成标题、描述、标签
  ├──► S3  files/<机器>/<绝对路径>              原文件，版本控制
  ├──► S3  previews/<机器>/<绝对路径>.pdf       office 文件的 PDF 预览
  ├──► S3  previews/<机器>/<绝对路径>.jpg       pdf、office 文件的封面（第一页）
  └──► S3  index/<机器>.json                    这台机器的索引，带 If-Match 条件写

浏览器 ──► Web Function（密码登录）
             ├─ /                      列表 + 搜索
             ├─ /view/<key>            预览页
             ├─ /files/<key>           小文件直接返回；视频和大文件 302 跳 S3 预签名链接
             └─ /api/search            合并所有 index/*.json 后搜索
```

为什么这样分：

- **描述在开发机上生成**：「因为哪句需求产生的」只存在本机的 agent 会话记录里，云端看不到。开发机本来就能调 Bedrock。
- **每台机器一个索引文件**：多台机器同时上传时，不会互相覆盖同一个文件。同一台机器上 watcher、`note`、`backfill` 是不同进程，可能同时写自己的索引，所以写索引用 S3 条件写（`If-Match` ETag，冲突了就重读重试）。
- **视频走预签名链接**：大文件不经过函数，不占函数时间，浏览器拖进度条时用的 Range 请求也由 S3 直接支持。
- **html 由函数直接返回**：路径不变，html 里用相对路径加载的图片能正常显示，前提是这些图片也归档了（见“哪些算提过”的最后一条）。

## 云资源（CloudFormation，`skills/artifacts/infra/template.yaml`）

| 资源 | 说明 |
|---|---|
| `AWS::S3::Bucket` | 名字 `artifacts-<account>-<region>`；开版本控制，阻止公开访问，SSE-S3，7 天后清理没传完的分片；`DeletionPolicy: Retain`，删 stack 也不删数据 |
| `AWS::S3::BucketPolicy` | 拒绝非 HTTPS 访问；允许 `lambda.amazonaws.com` 读 `code/web.zip`，用 `aws:SourceArn` 限定为这个函数的 Revision。Lambda 建 Revision 时会检查这条权限，所以 Revision 要等 bucket policy 建好 |
| `AWS::IAM::Role` | Web Function 执行角色：写日志，对 bucket 只读（GetObject、ListBucket、ListBucketVersions） |
| `AWS::IAM::ManagedPolicy` | 开发机写入用的最小权限：读 bucket，只能写 `files/`、`previews/`、`index/`（写不了 `code/`），能删 `files/`、`previews/` 下的对象版本（`forget` 和过期要用），调 Bedrock，读这个 stack。挂到其它机器的角色或用户上 |
| `AWS::Lambda::WebFunction` | `artifacts` |
| `AWS::Lambda::WebFunctionRevision` | 代码包是 `s3://<bucket>/code/web.zip`，固定到具体的对象版本；`nodejs24.x` |
| `AWS::Lambda::WebFunctionEndpoint` | `HomeRegion`，`ApplicationManaged`（登录在应用里做） |

Web Function 的代码包必须放在带版本控制的 S3 里，但 bucket 本身也在这个 stack 里。所以 `artifacts deploy` 分两步：第一步只建 bucket 和角色，上传代码包后，第二步再建 Revision 和 Endpoint。脚本可以重复跑，每次改了代码重新部署，都会生成一个新的 Revision。

## 数据格式

S3 key：`files/<machine>/<绝对路径去掉开头的 />`，例如 `files/devbox/home/me/shop-architecture.html`。路径固定，同一个文件改了 5 次，就是这个 key 的 5 个版本。

`index/<machine>.json`：

```json
{
  "machine": "devbox",
  "updated": "2026-11-30T08:00:00Z",
  "forgotten": { "/tmp/notes/draft.md": "2026-12-02T05:00:00Z" },
  "items": {
    "/home/me/shop-architecture.html": {
      "key": "files/devbox/home/me/shop-architecture.html",
      "path": "/home/me/shop-architecture.html",
      "machine": "devbox",
      "name": "shop-architecture.html",
      "type": "html",
      "size": 48213,
      "mtime": "2026-11-20T03:12:00Z",
      "uploaded": "2026-11-20T03:12:09Z",
      "sha256": "…",
      "versionId": "…",
      "versions": 3,
      "project": "shop",
      "branch": "main",
      "agent": "claude-code",
      "session": "…",
      "prompt": "画一张整体架构图",
      "title": "商城系统整体架构图",
      "description": "画了网关、订单服务和支付服务之间的调用关系。",
      "tags": ["架构图", "微服务"],
      "note": "",
      "excerpt": "正文前 2000 字",
      "preview": null,
      "cover": null,
      "errors": []
    }
  }
}
```

- `type` 取值：`md`、`html`、`pdf`、`office`、`image`、`video`。
- `project`：文件所在 git 仓库的名字。worktree 用主仓库的名字（从 `git rev-parse --git-common-dir` 得出）。不在仓库里就是 `null`。
- `agent`、`session`、`prompt`：找不到产生它的会话（比如是人手动建的文件）就是 `null`。这是正常情况，不算错误。
- `errors`：派生步骤失败的记录，比如描述生成失败、转 PDF 失败。原文件照样上传，错误在网页上显示出来，不会悄悄吞掉。
- `forgotten`：用 `artifacts forget` 删掉的路径和删除时间。没有就省略。
- 本地文件删了，S3 和索引里的记录保留，直到过期。归档的意义就在这里。

## 采集规则

一个文件同时满足下面几条才会上传：

1. 扩展名在上面的类型表里，大小在 1 B 到 500 MB 之间。
2. 相对监控根目录的路径里，没有以 `.` 开头的目录，也没有这些目录：`node_modules`、`__pycache__`、`venv`、`dist`、`build`、`coverage`、`target`、`site-packages`、`playwright-report`、`test-results`、`frames`（视频渲染逐帧输出的图片，一次几千张），`claude-<本机用户的 uid>`（Claude Code 的临时目录 `/tmp/claude-<uid>`，里面是它自带的 skill 等文件），以及测试和构建的临时目录：`pytest-of-<用户名>`（pytest 的临时目录）和 `asset.<64 位十六进制>`（CDK synth 暂存的 asset）。2026-12-04 一台开发机上这两类占了监控目录的 19 万个（共 22.4 万），把 inotify 名额用完了。`out` 不在里面：brand skill 和视频脚本把成品写进 `out/`，构建产物有“提过”那条挡着。代价是回复里提到 Next.js 之类的导出目录 `out/` 时，它第一层的 html 和图标会被收进来，在网站上显示不出样式。
   - 内容规则认不出一张图片是下载的还是生成的，所以靠约定在源头分开：agent 把下载或抓取的资料放进以 `.` 开头的目录（比如 `.ref/`），这一条就会跳过它们。约定写在 SKILL.md 里，也写在每台机器的 `~/.claude/CLAUDE.md` 和 `~/.codex/AGENTS.md` 里（手工添加，不随 `artifacts install` 带过去）。
3. 如果在 git 仓库里，`git ls-files --error-unmatch` 判定它没被跟踪。
4. 不是下载或拷贝来的材料，也不是名不副实的文件：
   - 不是从网站存下来的网页：网页里写了自己的网址（`<link rel="canonical">` 或 `og:url`），又从网站根目录加载样式、脚本或图片（`/_next/static/…`）。这些资源没有一起下载，归档后也显示不出原样。
   - 不在 git 仓库外的项目副本里：从文件所在目录往上找，直到监控根目录（不含根目录本身），哪一层有 `package.json`、`pyproject.toml`、`setup.py`、`go.mod`、`Cargo.toml`、`pom.xml` 或 `SKILL.md`，就算解压或拷贝来的源码。`SKILL.md` 认的是拷贝出来的 skill 文件夹，比如为了评审把 brand skill 整个拷到 `/tmp`。
   - 内容和扩展名对得上，看文件开头的字节：pdf 要有 `%PDF-`，pptx、docx、xlsx 要是 zip，图片要是 PNG、JPEG、GIF 或 WebP（svg 不查），视频要是 MP4、MOV 或 WebM。加了密码或 2007 年以前格式的 Office 文件（开头不是 zip）也不收，LibreOffice 和模型都打不开它们。比如测试脚本用全零字节写的 `big40.pptx`，转 PDF 和生成描述都注定失败，在网站上只剩一串报错。扩展名写错但确实是图片的（PNG 存成了 `.jpg`）照收，生成描述时按实际格式送给模型。
   - 视频要有画面：只有声音的 `.webm`（下载或合成的语音常是这种）不收，音频不在类型表里。音频自带的封面图不算画面。没装 ffprobe 时查不了这一条，文件照常上传，生成描述那步会把缺 ffmpeg 的错误记在条目上。
   - `artifacts upload` 不受第 2 条和这一条限制。
5. 新文件要 agent 跟用户提过，见下面的“哪些算提过”。还没提过的文件先记着，每分钟重新查一次，文件 mtime 过了 24 小时还没提过就放弃。已经归档过的文件不用再提，改了内容照常收新版本。`artifacts upload` 不受这一条限制。
6. 文件写完 5 秒内不再变化，才算写完了。md、html、svg 里有像密钥的字符串（AWS 密钥、私钥、GitHub、Slack、Anthropic、OpenAI、Google 的 token）就不收；`artifacts upload` 不受这一条限制。
7. `sha256` 和索引里记录的不一样，才算有新内容。内容没变就不上传。新文件的内容和本机索引里另一个路径完全一样，也不上传，比如同一个报告在三个目录各拷了一份。已归档的 html、md 要显示的文件除外：网页按自己的路径找图，图必须放在那个路径上。`artifacts upload` 不受后一半限制。
8. 文件的 mtime 不早于 watcher 安装时间，或者是 `backfill` 指定的起始时间。watcher 重启后，会补上停机期间新产生、提过的文件。
9. 不在索引的 `forgotten` 里。`artifacts upload` 不受这一条限制，传完就从 `forgotten` 里去掉。

## 哪些算提过

看本机最近 24 小时内改过的会话文件，位置和下面“找到触发产物的需求”一样。watcher 停过一阵的话，启动时往回看到上次上传的时候；`backfill` 看 `--days` 天内的。下面任意一条成立，就算 agent 跟用户提过这个文件：

- agent 回复用户的文字里出现了它的路径，或它所在目录的路径（只算正好那一层，上一层不算；`/`、`~`、`/tmp` 这三个目录不算），而且文件是在这个会话开始以后改过的（按会话文件第一行的时间，留 5 秒误差）。用户让 agent 看的旧文件，比如“帮我看下 /tmp/银行流水.pdf”，回复里提到也不收；用户自己的消息里写过的路径，文件要在那条消息之后改过才算，所以会话开了好几天、中途下载的文件也不会被收（2026-12-04 安全扫描）。Claude Code 取 assistant 消息里的 text，Codex 取 assistant 的 `output_text`。T3 Code 的 `send_to_user` 和 `html_preview` 工具的参数也算回复。
- agent 用写文件的工具直接写了它：Claude Code 的 Write、Edit、MultiEdit、NotebookEdit，Codex 的补丁（`*** Add File:`、`*** Update File:`、`*** Move to:`），不管是 apply_patch 工具还是 shell 命令打的。
- 已归档的 html 或 md 用相对路径加载它：html 的 `src`、`srcset`、`poster`、`data` 属性，SVG 的 `<image href>`，CSS 的 `url()`，md 的 `![](…)`、`![…][id]` 和里面的 html。比如报告 `report/index.html` 写了 `<img src="img/a.png">`，`report/img/a.png` 就算提过。加载的文件要在网页的顶层目录里：从网页往上找，`/`、`~`、`/tmp` 下面的第一层目录。`/tmp/proj/docs/a.html` 能加载 `/tmp/proj/img/a.png`，`../../home/u/x.pdf` 不算；按解析掉软链接以后的真实路径判断。网页直接放在 `/`、`~`、`/tmp` 下面的，加载的文件一律不算，要显示图就把网页和图放进同一个文件夹。只是链接过去的（`<a href>`、`[文字](b.md)`）不算，不然一个 README 会把它链到的整个仓库文档都带进来。网页归档后，watcher 马上把它加载的文件再查一遍，所以先写图片、后写网页也不会漏，包括之前因为没提过或内容重复被跳过的图。`backfill` 先看网页，同一批要补传的网页加载的文件也算。超过 5 MB 的网页不看它加载了什么。第 2、3、4 条照常生效，监控根目录以外的也不收：报告引用了 `.ref/` 里下载的图、`build/` 下的图、git 跟踪的图，或者用 `../` 引用了根目录外面的文件，这些在归档里都显示不出来。

路径可以是绝对路径、`~/` 路径，或按会话 cwd 解析的相对路径。`file://` 链接按 URL 解码；去掉结尾的 `:行号`、`#锚点` 和 `.:!?`；路径前后紧贴的中文也去掉，比如“写到/tmp/a/report.html里”。

这条规则会漏掉脚本批量生成、回复里只提了上一层目录的文件，比如 `i18n/en/labs/*.html` 翻译页。漏掉的用 `artifacts upload` 手动补。

## 删除和过期

两种删除都只动 S3 和索引，本地文件不动。删除是把这个 key 的每个版本按版本号删掉，不留删除标记，网页上就找不到了。每台机器只删自己 `files/<machine>/`、`previews/<machine>/` 下的对象，只改自己的索引。

- **`artifacts forget <文件>…`**：删掉这些文件的所有版本、PDF 预览、封面和索引条目，路径记进 `forgotten`。之后 watcher 和 `backfill` 都跳过它，哪怕 agent 又在回复里提到它、已归档的网页加载它。还没归档的文件也能 forget，用来提前挡住。想再收，用 `artifacts upload`。
- **过期**：watcher 启动时和之后每 24 小时清理一次，删掉归档满 60 天的版本（按 S3 的 `LastModified`）。还在改的文件只删旧版本，索引里的版本数跟着减；最新版本也满了 60 天，就连索引条目一起删。过期的文件不记进 `forgotten`：之后改了内容、agent 又提到它，照常当新文件收。
  - 例外：留下来的网页要显示的文件（“哪些算提过”最后一条），保留当前版本，只删旧版本。不然报告上周改过、截图两个月没动，报告就没图了。网页加载了什么从本地读，本地网页删了就不再算。
  - 例子：一份报告 12-01 归档，12-20 改过一次。到 01-30，12-01 那个版本删掉，条目还在，版本数从 2 变 1。到 02-18，12-20 的版本也删掉，条目没了。
  - 清理在每台机器的 watcher 里做。一台机器不再跑 watcher，它的归档就不会过期，要手动清。
- 两种删除都先改索引再删对象。删对象失败（比如没有删除权限）时，索引里已经没有这个条目，留下的对象下次清理时删掉，forget 可以重跑。
- 已经部署过的账号，先 `artifacts deploy` 让 writer policy 带上删除权限，再更新各台机器。
- 取舍：writer policy 允许删 `files/*`、`previews/*` 下任何机器的版本，没有按机器限定。按机器限定要给每台机器单独的 policy 或 principal tag；现在所有机器都是同一个人的，不做。

## 找到触发产物的需求

只在本机找，按时间倒序，看最近 24 小时内改过的会话文件：

- Claude Code（T3 Code 也一样）：`~/.claude/projects/*/*.jsonl`
- Codex：`~/.codex/sessions/**/rollout-*.jsonl`

一次工具调用（Write、Edit 的 `file_path`，Bash、exec 的命令，apply_patch 的补丁）满足下面任意一条，就算提到了这个文件：

- 出现了绝对路径或 `~/` 路径。
- 出现了相对路径，且按调用的 cwd、命令里的 `cd <目录>` 解析后指向这个文件。
- 命令里的 `W=/some/dir`、`W=$PWD/out` 这类变量赋值展开以后，满足上面两条之一。`$PWD` 是命令执行时的目录。
- 复制或移动到它所在的目录：命令里同时出现了文件名和它所在目录的路径，例如 `cp /tmp/a.pptx /w/out/`。目录要正好是它所在的那一层，`/w/out/sub/` 不算。

只看记录时间不晚于文件 mtime 加 5 秒的调用，因为之后才 `ls`、`cat` 它的调用不可能是产生它的那次。所有会话里取时间最晚的那次调用，再往前找最近一条真人消息作为 `prompt`，截断到 500 字。

规则细节：

- 对话进行中补发的消息算真人消息。Claude Code 把它记成 `queued_command` 附件。
- 工具结果、系统注入的内容（以 `<` 开头的块、`# AGENTS.md`）不算真人消息。客户端以用户名义发的消息也不算：上下文压缩后的摘要（`This session is being continued…`）、`[Request interrupted by user…]`，T3 Code 的 PR 通知（`Update on pull request #`）、线程通知（`[T3 Code: `）、子任务完成通知（`Delegated task `）和自动续跑提示（`You were interrupted. Continue where you left off`、`You were interrupted; resume ticket #`、`Continue where you left off. Your last turn was cut short`）。
- 如果是 Claude Code 子代理（`<session>/subagents/*.jsonl`）产生的，取父会话里那次调用之前的真人消息。

## 生成描述

调用 Bedrock Converse，模型默认 `us.anthropic.claude-haiku-5-5`，可以在配置里改。用强制工具调用拿到结构化输出 `{title, description, tags}`。

| 类型 | 送给模型的内容 |
|---|---|
| md、html、svg | 纯文本，最多 20 000 字 |
| pdf、docx、xlsx | Converse document block（不超过 4.5 MB，超过了只送元数据） |
| pptx | 转出的 PDF |
| 图片 | image block（不超过 3.75 MB），格式按文件开头的字节定，不按扩展名 |
| 视频 | ffmpeg 在 10%、50%、90% 处各抽 1 帧 |

每次都附上文件名、路径、项目、`prompt` 和 `note`。标签写内容主题，和项目名、扩展名、类型重复的标签会被去掉。`excerpt` 只给文本类文件存，正文前 2000 字。

pptx、docx、xlsx 的 PDF 预览要用 LibreOffice，Impress、Writer、Calc 三个组件都要装上。

pdf 和 office 的封面由 watcher 生成：`pdftoppm`（poppler，Linux 装 `poppler-utils`，macOS 用 `brew install poppler`）把第一页转成 JPEG，长边 800 px，约 25 KB，一页几十毫秒。office 用它的 PDF 预览来画，没有预览就没有封面。存在 `previews/<机器>/<绝对路径>.jpg`，条目的 `cover` 记它的 key，删除和过期跟 PDF 预览一样处理。封面不在网站里现画：Lambda 上没有 poppler，在网站页面里用 pdf.js 解析 PDF 又会让不可信的文件跑在网站的源下（CVE-2024-4367）。没装 poppler 时文件照常归档，条目记一条 `cover:` 错误，卡片显示扩展名。

## Web Function

- 监听 `AWS_LAMBDA_HTTP_ENDPOINT`（格式 `host:port`），入口 `index.js`，Node.js 内置 `http`，不用框架。
- 环境变量：`BUCKET`、`PASSWORD_HASH`、`SESSION_KEY`。`PASSWORD_HASH` 是 scrypt 的 `salt:hash`，在本地算好后作为 NoEcho 参数传进来。`SESSION_KEY` 是签 cookie 的 32 字节随机密钥，`artifacts deploy` 每次设新密码时换一个（所有会话随之失效），也是 NoEcho 参数。它以前从 `PASSWORD_HASH` 派生，哈希本身就等于登录凭据：部署时哈希出现在 `aws` 的命令行参数里，同机其他用户用 `ps` 就能看到，拿到就能伪造 cookie（2026-12-04 安全扫描）。现在两个参数都写进一个只有本用户可读的临时文件，用 `--parameter-overrides file://…` 传给 `aws cloudformation deploy`，按 Ctrl-C 中断也会删掉。两个值仍在函数的环境变量里：能读函数配置的人能伪造 cookie，但这样的人本来就能直接读 bucket。
- 登录：`GET/POST /login`，成功后发 30 天有效的 `HttpOnly; Secure; SameSite=None` cookie。其它路径没登录时，页面请求跳到 `/login`，API 请求返回 401。
  - 密码错了固定等 1 秒再回答。同一个 IP 15 分钟内错 10 次以后返回 429。
  - 登录后跳回的 `next` 只能是本站路径。
- 产物内容不可信，因为 `/tmp` 里可能有下载来的文件，所以产物里的脚本不能以本站身份运行。
  - html、htm、svg 和渲染后的 md 都带 `Content-Security-Policy: sandbox allow-scripts allow-popups allow-forms allow-modals`，预览 iframe 也加 `sandbox`。
  - 沙箱里的页面加载同目录的相对图片时算跨站请求，所以 cookie 用 `SameSite=None`。因此任何 GET 路由都不能改状态。
- `GET /api/search?q=&machine=&project=&type=&offset=&limit=`：返回命中的条目（不带 `excerpt`，它只用来搜索）和各筛选项的计数。`index/*.json` 按 ETag 缓存。
  - 搜索规则：按空格拆成多个词，每个词都要在某个字段里出现（不区分大小写，按子串匹配，中文也能搜）。
  - 排序：标题或文件名命中的排前面，其次是描述和标签命中的，同一档里新的在前。
- `GET /`：列表页。顶部一句话标题，下面是深色的类型方块（带数量，点一下按类型筛选），再下面是机器、项目筛选和搜索框，然后是三栏卡片。没有筛选和搜索时，第一张卡横跨两栏。
  - 卡片从上到下：类型 · 时间 · 项目或机器、封面、标题、描述、需求原话（一行）、派生步骤的错误。
  - 封面：图片和视频直接显示；md 和 html 用缩小的 iframe 显示页面本身，打开的地址和详情页相同（html 按 1280 px 宽、md 按 960 px 宽排版，再缩到卡片宽度）；pdf、office 显示第一页：像一张纸放在类型底色上，竖版文档露出上半页，横版幻灯片整页可见；还没有封面的 pdf、office，以及超过 2 MB 的 md、html，显示扩展名和文件名。
  - 封面 iframe 的 `sandbox`：html 只给 `allow-scripts`，md 什么都不给。卡片里的页面不能弹窗、提交表单或跳走，但 html 的脚本在列表页滚到它时就会运行。
  - 卡片离屏幕 1500 px 以内才放进 iframe，离开就移除，一直往下滚也只留少量页面在内存里。
- `GET /static/…`：字体和 logo，不用登录，带 `Access-Control-Allow-Origin: *`，沙箱里的 md 页面也能用这些字体。
- 外观用 MingfeiQ brand 的颜色和字体（`skills/brand/tokens/tokens.json`）：Space Grotesk、Inter 和 JetBrains Mono 只取拉丁字符子集，转成 woff2 放在 `web/static/fonts/`；中文用系统字体。
- `GET /view/<key>`：标题、描述、下载和全屏预览按钮、标签；下面左边是预览区，右边一栏依次是需求原话、补充说明、详情、历史版本。
  - 全屏预览把预览区放到全屏，按 Esc 退出。没有预览，或者浏览器不支持元素全屏（iPhone Safari）时不显示这个按钮。
  - md：iframe 打开 `/files/<key>?render=md`，在沙箱里渲染。开头的 YAML front matter 不显示。
  - html、pdf：iframe 打开 `/files/<key>`。
  - office 文件：iframe 打开 PDF 预览；没有预览就只给下载链接。
  - 图片：`<img>`。
  - 视频：`<video>`。
- `GET /files/<key>[?v=<versionId>]`：视频，或者大于 10 MB 的文件，302 跳到 5 分钟有效的预签名链接；其它文件由函数直接返回，并带上正确的 Content-Type。

## 命令行（`artifacts`，Node.js 24）

| 命令 | 做什么 |
|---|---|
| `artifacts deploy [--region] [--stack artifacts]` | 每个账号跑一次。部署或更新云资源，第一次部署要设密码（从标准输入读，或用 `--password-file`），最后打印访问地址 |
| `artifacts install [--machine 名字] [--root 目录]… [--region] [--stack]` | 每台机器跑一次。把运行文件装到 `~/.local/share/artifacts`，写 `~/.config/artifacts/config.json`，装后台服务，建 `~/.local/bin/artifacts`。检查能不能访问 stack，访问不了就给出挂哪个 policy 的指引 |
| `artifacts status` | 服务状态、配置、访问地址、本机已归档的数量、保留期 |
| `artifacts backfill [--days 30] [--yes]` | 不加 `--yes` 只列数量和总大小，以及各条规则挡掉了多少，加了才上传 |
| `artifacts upload <文件>…` | 手动上传，规则同上，但跳过第 2、4、5、8、9 条和第 7 条的后一半。内容没变、条目却有报错，或者是 pdf、office 却还没有封面（有封面之前归档的）时，不传新版本，重新跑一遍预览、封面、描述和摘要，用来在报错原因修好后补上。这次又失败的步骤保留原来的结果，会话日志里已经找不到的需求原话也保留 |
| `artifacts forget <文件>…` | 从归档里删掉这些文件，以后也不再收，见“删除和过期” |
| `artifacts note <文件> <文字>` | 给已经归档的文件补一段说明，会被搜索 |
| `artifacts search <关键词> [--project] [--machine] [--type] [--json]` | 搜索所有机器的产物，打印预览链接 |
| `artifacts url <文件>` | 打印这个文件的预览链接 |
| `artifacts watch` | 后台服务的入口 |
| `artifacts uninstall` | 停掉并删除后台服务，S3 数据和配置都保留 |

配置只有一个文件 `~/.config/artifacts/config.json`，只存下面这些。bucket 名和访问地址每次从 stack 的输出里读，不在本地另存一份：

- `stack`、`region`
- `machine`
- `roots`
- `model`
- `since`（安装时间）

## 不做

- CloudFront、自定义域名、多用户和权限分级。
- 语义搜索（向量检索）。
- 本地删了文件，S3 跟着删。
- html 引用的 css、js 等非产物类型的文件。这类文件不上传，html 里引用的外部样式会丢失。agent 产出的 html 大多是单文件，影响不大。

## 验收

在这台 EC2 上真实部署，做端到端验证：

1. `artifacts deploy` 建好 stack；浏览器打开访问地址，没登录时跳到 `/login`，密码错了进不去，密码对了能进。
2. `artifacts install` 以后，让 agent 在一个 worktree 里新建 html、md、pptx、png、mp4 各一个，并在回复里给出路径，回复后 2 分钟内都出现在列表里，每个都有描述和标签。没提过的文件不上传。
3. 由 Claude Code 会话产生的文件，`prompt` 是那句需求的原话。
4. 每种类型都能在预览页正常显示：pptx 显示 PDF 预览，视频能拖进度条。pdf 和 pptx 的列表卡片显示第一页。
5. 改一下 html 再保存，版本数加 1，旧版本能打开。
6. 已经被 git 跟踪的文件、`node_modules` 里的文件，都不会上传。
7. 两个不同的 `machine` 名同时写入，两边的条目都在，没有互相覆盖。
8. 搜索中文关键词、搜标签、搜需求原话，都能命中。
9. `artifacts search` 和 `artifacts url` 在命令行里能用。
10. `python scripts/check.py` 通过。
11. `artifacts forget` 一个已归档的文件以后，网页上找不到它，S3 里没有它的版本。再在回复里提到它、重启 watcher，它也不会回来；`artifacts upload` 能把它收回来。
12. 测试脚本用 0 天的保留期跑一次清理，只删本机前缀下的版本，别的机器的不动，索引条目跟着删。
