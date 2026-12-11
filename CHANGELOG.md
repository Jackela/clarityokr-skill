# Changelog

Notable changes to this skill are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Version numbers are the `metadata.version` in `clarityokr/SKILL.md`.

## [Unreleased]

### Changed

- Document the split with Jackela/ClarityOKR, why this repository is named `clarityokr-skill`, and which secret-scanning settings a user-owned public repository can enable.

## [0.1.1] - 2026-12-11

### Added

- `check-review`, `check-progress`, and `check-regen` enforce the review snapshot, the append-only progress log, and regenerate-by-id. A document that only passes `check` can still break those rules.

## [0.1.0] - 2026-12-11

### Added

- Agent skill that turns a vague goal into one Objective and measurable Key Results: one mutually exclusive question at a time, then progress, review, and regenerate-by-id.
- `scripts/okr.mjs` checks the ClarityOKR v0.3.9 limits and renders the desktop Markdown export. `check --draft` accepts the flag on either side of the file path.

[0.1.1]: https://github.com/Jackela/clarityokr-skill/releases/tag/v0.1.1
[0.1.0]: https://github.com/Jackela/clarityokr-skill/releases/tag/v0.1.0
