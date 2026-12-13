# platform

Lathonia Core — identity and ABAC, readiness, proposals, ledger, MCP server and web app.

| | |
|---|---|
| Sector | Systems |
| Kind | core |
| Default project type | `software` |
| Risk tier | high |
| Physical impact | no |

## Systems in this repository

- `core.identity`: Identity and ABAC
- `core.readiness`: Growth and readiness engine
- `core.ledger`: Contribution ledger
- `core.finance`: Finance and funding rules
- `core.validation`: Assurance engine (package validation)
- `core.governance`: Governance engine (voting)
- `core.mcp-gateway`: MCP Gateway
- `core.api`: Platform API
- `core.web`: Sector workspaces (web)

## What every pull request here must pass

- Format and lint (software)
- Tests (software)
- Build (software)
- CodeQL code scanning has no high alerts (software)
- Signed commits (any)
- Secret scanning push protection (any)
- Code owner approval (any)
- No new vulnerable or disallowed dependencies (any)
- Sector maintainer approval (any)

Sectors affected through the dependency graph add their own approvals and checks. The **Lathonia gate**
check on each pull request lists exactly what is still missing.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Security problems go to
[private vulnerability reporting](https://github.com/lathoniagroup/platform/security/advisories/new), never to an issue.
