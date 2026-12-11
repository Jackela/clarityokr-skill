# clarityokr-skill

[![check](https://github.com/Jackela/clarityokr-skill/actions/workflows/check.yml/badge.svg)](https://github.com/Jackela/clarityokr-skill/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Agent Skill for [ClarityOKR](https://github.com/Jackela/ClarityOKR)'s clarify-to-OKR behavior. It turns a vague goal into one Objective and measurable Key Results: one mutually exclusive question at a time, then progress, review, regenerate-by-id, and Markdown or JSON export. The checker follows ClarityOKR v0.3.9 (`4cc69ed`).

## Two repositories

The desktop app stays in [Jackela/ClarityOKR](https://github.com/Jackela/ClarityOKR): installers, the tray, the sticky note, and `clarityokr.db`. This repository publishes the agent skill for that same v0.3.9 behavior.

GitHub treats `Jackela/clarityokr` as the existing desktop repository, so this repository is named `clarityokr-skill`. The Agent Skills spec requires the directory that contains `SKILL.md` to be named `clarityokr`, matching `name` in [`clarityokr/SKILL.md`](clarityokr/SKILL.md). Copy that directory, not the repository root.

## Install

Copy that directory into the folder your agent scans. Keep the directory name `clarityokr`:

```bash
git clone https://github.com/Jackela/clarityokr-skill.git
mkdir -p ~/.agents/skills
cp -R clarityokr-skill/clarityokr ~/.agents/skills/clarityokr
```

The same folder works for other Agent Skills clients (`~/.claude/skills/`, `~/.codex/skills/`). Install `clarityokr/`, not the repository root.

## Run the checker

From `clarityokr/`, with Node.js 20 or newer:

```bash
node scripts/okr.mjs self-test
node scripts/okr.mjs check path/to/okr.json
node scripts/okr.mjs check --draft path/to/okr.json
node scripts/okr.mjs render path/to/okr.json
node scripts/okr.mjs check-review before.json after.json
node scripts/okr.mjs check-progress path/to/okr.json path/to/okr.json.progress.jsonl
node scripts/okr.mjs check-regen before.json after.json --returned returned.json
```

`check` exits 0 when the JSON matches the v0.3.9 limits. `--draft` may sit on either side of the path. `render` prints the Markdown reading copy. `check-review`, `check-progress`, and `check-regen` enforce the review snapshot, the append-only progress log, and regenerate-by-id. The script has no dependencies.

## Layout

| Path | Role |
| --- | --- |
| `clarityokr/SKILL.md` | Instructions the agent loads |
| `clarityokr/references/lifecycle.md` | Progress, review freeze, regenerate-by-id, save |
| `clarityokr/scripts/okr.mjs` | Checker and Markdown renderer. `LIMITS` is the source of the numbers |
| `clarityokr/tests/` | Tests that import those functions and run the documented draft command |

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). From the repository root:

```bash
node --test clarityokr/tests/*.test.mjs
node clarityokr/scripts/okr.mjs self-test
```

CI runs that suite on Node.js 20, 22, and 24. `.nvmrc` is 22.

## Further reading

- [Changelog](CHANGELOG.md)
- [Security](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [License](LICENSE)
