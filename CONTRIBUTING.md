# Contributing

Issues and pull requests are welcome. The desktop app lives in [Jackela/ClarityOKR](https://github.com/Jackela/ClarityOKR). Changes here are the agent skill and its checker.

## Setup

Node.js 20 or newer. `.nvmrc` names the version CI treats as current (22). There are no package dependencies.

```bash
git clone https://github.com/Jackela/clarityokr-skill.git
cd clarityokr-skill
node --test clarityokr/tests/*.test.mjs
node clarityokr/scripts/okr.mjs self-test
node clarityokr/scripts/okr.mjs check --draft clarityokr/tests/fixtures/valid-draft.json
```

## Pull requests

One topic per pull request. CI must pass on Node.js 20, 22, and 24.

When a change is visible to someone using the skill or the checker, add a line under `## [Unreleased]` in `CHANGELOG.md` before opening the pull request. Create that heading if it is not there. Use `Added`, `Changed`, or `Fixed`.

The directory that contains `SKILL.md` stays named `clarityokr`, matching the `name` field. Limits live in the `LIMITS` block at the top of `clarityokr/scripts/okr.mjs`. Tests import `validate` and `renderMarkdown` from that file. The draft command and the review, progress, and regenerate commands are run as real processes.
