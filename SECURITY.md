# Security policy

## Reporting

Report a vulnerability in this repository privately:

https://github.com/Jackela/clarityokr-skill/security/advisories/new

Include what you ran, the effect, and whether a document or script in this repo is involved. Please wait for a coordinated fix before writing about it in public.

Conduct reports go to the maintainer at k740724287@gmail.com.

## What this repository holds

The skill is instructions plus a local Node checker. It does not take an API key, open a network connection, or read `clarityokr.db`. Do not send credentials in an issue.

The Electron app's key handling and sandbox are out of scope. Report those to [Jackela/ClarityOKR](https://github.com/Jackela/ClarityOKR/security/advisories/new).

## Scanning

This is a user-owned public repository. Secret scanning and push protection are on. Dependabot security updates, CodeQL, and private vulnerability reports are on. The check workflow also rejects credential-shaped strings.

Validity checks and non-provider patterns stay off. GitHub offers those only on organization repositories that have GitHub Secret Protection. A request to enable them on this account leaves both settings disabled.
