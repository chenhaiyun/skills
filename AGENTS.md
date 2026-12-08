# Agent notes

This repo is Magic's collection of agent skills, published as Claude Code plugins (`.claude-plugin/marketplace.json`) and installable with `npx skills add chenhaiyun/skills`.

## Layout

- `skills/<skill>/` is one skill: a `SKILL.md` and everything it uses, ready to install as committed. Plugins install the folder as it is, so it can't depend on a build step at install time.
- Each skill is also one plugin of the same name, listed in `.claude-plugin/marketplace.json` with `"source": "./skills/<skill>"` and `"skills": ["./"]`. In Claude Code it shows up as `<skill>:<skill>`.
- A skill's own developer notes live in its folder (for example `skills/brand/AGENTS.md`). Read them before changing that skill.

## Adding a skill

1. Create `skills/<name>/SKILL.md`. Its frontmatter `name` must equal the folder name, and its `description` says what it does and when to use it, in 1024 characters at most. An unquoted value can't contain `: ` or ` #`, end with `:`, or start with one of ``[ ] { } & * ! | > % @ ` ? - , #``; quote it or reword it. Otherwise strict YAML parsers (`npx skills`, Codex) skip the skill, while Claude Code still loads it. Use skill-creator to draft and test it.
2. Add a plugin entry for it to `.claude-plugin/marketplace.json`: `"name": "<name>"`, `"source": "./skills/<name>"`, `"skills": ["./"]`, `"strict": false`.
3. Add the skill to the table in `README.md`.
4. Put tests in `<skill>/tests/` when the skill has scripts; `scripts/check.py` runs them.

## Checks

- `scripts/check.py` must pass before a commit. It checks every SKILL.md's frontmatter and leftover token placeholders, checks that every marketplace path exists and every skill is listed, and runs each skill's tests. Run it with the Python the brand skill's setup prints, since brand's tests need its packages, after `npm ci` in `skills/artifacts`. The setup also wants Chromium on the machine, and says so when it's missing:
  ```bash
  (cd skills/artifacts && npm ci)
  py=$(bash skills/brand/setup.sh) && "$py" scripts/check.py
  ```
- `claude plugin validate .` validates the marketplace manifest.
- CI runs `scripts/check.py` and the Agent Skills reference validator (`skills-ref validate`, one skill at a time) on pull requests.
- Security: `security.yml` runs gitleaks (committed secrets) on every push and pull request, and dependency-review (newly added vulnerable dependencies) on pull requests; `codeql.yml` runs CodeQL weekly and on demand. Dependabot (`.github/dependabot.yml`) opens one grouped update PR per ecosystem and folder a week, for releases at least 7 days old. Pin every action to a commit SHA with its version in a comment, and keep `persist-credentials: false` on checkout. `main` is protected: changes land through a pull request whose `check` passes.
- Don't commit generated scratch data: test runs, screenshots, review workspaces.
