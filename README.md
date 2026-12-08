<img src="assets/icon.svg" width="64" height="64" alt="Magic">

# Magic skills

Magic 自己在用的 agent skill，每个 skill 是一个插件，可以装进 Claude Code、Codex、Cursor 等工具。

## Skills

| Skill（插件） | 做什么 |
|---|---|
| [brand](skills/brand/) | Magic 品牌视觉体系（墨绿·松烟配色、字体、标志），外加生成文档的工具：一份 JSON 或 Markdown 生成品牌化的 PPT、HTML 和 PDF，图表用 shadcn/ui Chart |
| [artifacts](skills/artifacts/) | agent 产生的 md、html、PPT、PDF、图片、视频自动归档到 S3，每个文件带 AI 写的描述；在一个带密码的网页（Lambda Web Function）上随时搜索、预览，多台开发机共用。还附带这套预览站的搭建方法，在别的项目里做文件列表和预览页时照着用 |
| [downloading-youtube-videos](skills/downloading-youtube-videos/) | 用 yt-dlp 和 ffmpeg 下载 YouTube 视频或单独导出音频（转成 Apple 设备能放的 m4a），下载后检查文件完整。下载失败时分清两种原因：网络被 YouTube 拦了（服务器 IP 常见），还是解题脚本缺失或过期，并给出对应的解决办法 |

## 安装

**Claude Code**，一步装好：

```
/plugin install brand --marketplace chenhaiyun/skills
```

或者分两步，先添加插件市场，再安装：

```bash
claude plugin marketplace add chenhaiyun/skills
claude plugin install brand@chenhaiyun
```

**Codex、Cursor、OpenCode 等其他工具**，用 [skills CLI](https://skills.sh) 安装。不加 `-a` 时会让你选择目标工具：

```bash
npx skills@latest add chenhaiyun/skills -a <agent>
```

同一个工具只用一种方式装。如果 Claude Code 已经装了插件，`npx skills` 就别再选 Claude Code，否则同一个 skill 会在列表里出现两次（比如 `artifacts` 和 `artifacts:artifacts`）。要注意两点：

- 在 Claude Code 里让 agent 跑 `npx skills add` 时，不加 `-a` 它也会顺带链接到 Claude Code，所以要写明工具，例如 `-a codex`。
- `npx skills update` 没有 `-a` 参数，会链接到上次 `add` 时选的那些工具。上次选过 Claude Code，更新后 `~/.claude/skills/` 里又会出现链接，这时用 `-a` 重新 `add` 一次。

`brand` 第一次用时，会自己运行 `setup.sh`，准备 Python 环境，用时约 6 秒。机器上需要有 Chromium 或 Google Chrome。

## 目录

```
.claude-plugin/marketplace.json   插件市场：每个 skill 登记成一个同名插件
skills/<skill>/                   一个 skill，提交时就是可以直接安装的完整文件夹
scripts/check.py                  检查每个 skill 的格式、插件清单是否完整，并运行各 skill 的测试
```

新增 skill 的步骤见 [AGENTS.md](AGENTS.md)。

## 许可证

- 代码：[MIT](LICENSE)。
- 字体：`skills/brand/fonts/` 下的 Space Grotesk、Inter、JetBrains Mono 使用 SIL Open Font License，许可证文件放在字体旁边。
- 图表包打包了 React、Recharts 等第三方库，它们的许可证全文见 `skills/brand/charts/dist/THIRD_PARTY_NOTICES.txt`。
- MingfeiQ 的名称和标志不在 MIT 授权范围内：你可以参考这套代码搭建自己的品牌系统，但请不要把 MingfeiQ 的名称或标志当作自己的品牌使用。
