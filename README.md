# clarityokr-skill

Agent Skill for [ClarityOKR](https://github.com/Jackela/ClarityOKR)'s clarify-to-OKR behavior. It turns a vague goal into one Objective and measurable Key Results: one mutually exclusive question at a time, then progress, review, regenerate-by-id, and Markdown or JSON export.

The Electron desktop app, its installers, tray, and SQLite database stay in `Jackela/ClarityOKR`. This repository publishes the skill only. The contract it checks is ClarityOKR v0.3.9 (`4cc69ed`).

The skill directory is `clarityokr/`. That name matches the `name` field in `clarityokr/SKILL.md`.

## Install

Copy the skill directory into the folder your agent scans, and keep the directory name `clarityokr`:

```bash
git clone https://github.com/Jackela/clarityokr-skill.git
mkdir -p ~/.agents/skills
cp -R clarityokr-skill/clarityokr ~/.agents/skills/clarityokr
```

The same `clarityokr` folder works for other Agent Skills clients (`~/.claude/skills/`, `~/.codex/skills/`). Install the folder itself, not the repository root.

## Run the checker

From `clarityokr/`:

```bash
node scripts/okr.mjs self-test
node scripts/okr.mjs check path/to/okr.json
node scripts/okr.mjs check --draft path/to/okr.json
node scripts/okr.mjs render path/to/okr.json
```

`check` reads a JSON document and exits 0 when it matches the v0.3.9 limits. `render` prints the Markdown reading copy. The script has no dependencies and needs Node.js 20 or newer.

## Tests

From the repository root:

```bash
node --test clarityokr/tests/*.test.mjs
node clarityokr/scripts/okr.mjs self-test
```

## License

[MIT](LICENSE)
