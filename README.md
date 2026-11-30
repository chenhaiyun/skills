<img src="assets/icon.svg" width="64" height="64" alt="MingfeiQ">

# MingfeiQ skills

MingfeiQ 自己在用的 agent skill，按插件分组，可以装进 Claude Code、Codex、Cursor 等工具。

## Skills

| 插件 | Skill | 做什么 |
|---|---|---|
| `brand` | [mingfeiq-brand](skills/brand/mingfeiq-brand/) | MingfeiQ 品牌视觉体系（墨绿·松烟配色、字体、标志），外加生成文档的工具：一份 JSON 或 Markdown 生成品牌化的 PPT、HTML 和 PDF，图表用 shadcn/ui Chart |

## 安装

**Claude Code**，一步装好：

```
/plugin install brand --marketplace tyyzqmf/skills
```

或者分两步，先添加插件市场，再安装：

```bash
claude plugin marketplace add tyyzqmf/skills
claude plugin install brand@tyyzqmf
```

**Codex、Cursor、OpenCode 等其他工具**，用 [skills CLI](https://skills.sh) 安装。不加 `-a` 时会让你选择目标工具：

```bash
npx skills@latest add tyyzqmf/skills -a <agent>
```

`mingfeiq-brand` 第一次用时，会自己运行 `setup.sh`，准备 Python 环境，用时约 6 秒。机器上需要有 Chromium 或 Google Chrome。

## 目录

```
.claude-plugin/marketplace.json   插件市场：每个插件对应 skills/ 下的一个文件夹
skills/<插件>/<skill>/            一个 skill，提交时就是可以直接安装的完整文件夹
scripts/check.py                  检查每个 skill 的格式、插件清单是否完整，并运行各 skill 的测试
```

新增 skill 的步骤见 [AGENTS.md](AGENTS.md)。

## 许可证

- 代码：[MIT](LICENSE)。
- 字体：`skills/brand/mingfeiq-brand/fonts/` 下的 Space Grotesk、Inter、JetBrains Mono 使用 SIL Open Font License，许可证文件放在字体旁边。
- 图表包打包了 React、Recharts 等第三方库，它们的许可证全文见 `skills/brand/mingfeiq-brand/charts/dist/THIRD_PARTY_NOTICES.txt`。
- MingfeiQ 的名称和标志不在 MIT 授权范围内：你可以参考这套代码搭建自己的品牌系统，但请不要把 MingfeiQ 的名称或标志当作自己的品牌使用。
