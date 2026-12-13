# Open Infrastructure Protocol (OIP) — reference implementation

A community-funded platform for building and running a **living hybrid-willow shopping and recreation
center** (≈150 × 100 m, 13 m high, central park with walking paths, playgrounds and tennis). Anyone can
contribute a project package; an AI assistant can help design it through the MCP server; the package is
validated automatically; shareholders vote; approved money is locked in escrow and released milestone by
milestone, only when the enterprise has the people and evidence in place to run it.

> **Prototype. No real money.** This repository runs on seed data, an in-memory store, a local Hardhat
> chain and a valueless test token (`tEUR`). Nothing here is deployed to mainnet and no token represents
> equity. Selling shares or tokens to the public is regulated: **securities, KYC and AML legal work must be
> done before any real use.** Sanctions lists in the code are examples only and must come from compliance.

## Bosanski — ukratko

- **Pravila pristupa (RBAC + ABAC + razdvajanje dužnosti)** provjerava server za svaku radnju. Uloga sama
  nije dovoljna: inženjer bez važeće licence u BiH ne može potvrditi fazu, neverifikovan član ne može
  predati projekt, ista osoba ne može potvrditi fazu i isplatiti novac, predlagač ne vodi izvedbu svog
  projekta, nadzorni snimci traže člana uprave, svrhu i broj slučaja.
- **Spremnost preduzeća** se računa iz ljudi i dokaza: Genesis → Foundation → Infrastructure → Assurance →
  Operational → Commercial → Expansion. Prodajni projekti se ne mogu predati dok nema operativnog
  menadžera, računovođe i pravnika. Kad dokaz istekne ili se opozove, sposobnost se ponovo zaključava.
- **Prijedlozi**: standardni paket (manifest + 9 foldera + PDF izvještaj), automatska validacija
  (prostor, inženjering, okoliš, požarna sigurnost uz živu ogradu, finansije), glasanje dioničara,
  obećanja, zaključavanje u escrow, potvrda kompletnog tima, isplata po fazama uz potvrde stručnjaka.
- **Pravilo 40 %**: bruto marža (finansiranje ≥ trošak / 0,6), a ne 40 % dodatka na trošak.
- **Escrow ugovor** (Solidity) radi isto na lancu: novac ide u ugovor, ne na račun firme.
- **Web aplikacija** na Coinbase Design System, **MCP server** za Claude, **CI/CD** na GitHub Actions.

## What is in the repo

| Path                  | What it is                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `packages/core`       | Domain logic: policy engine, readiness engine, validation pipeline, voting, finance, hash-chained ledger  |
| `packages/api`        | Fastify HTTP API. Every mutation goes through the policy engine                                           |
| `packages/mcp-server` | MCP server (12 tools) so an assistant can design packages against the real site rules                     |
| `packages/contracts`  | `ProposalEscrow.sol`: lock, readiness, attestations, milestone release with separation of duties, refunds |
| `apps/web`            | React app on the Coinbase Design System: readiness, parcel map, proposals, ledger, policy simulator       |
| `skills/oip-proposal` | Skill that teaches an assistant the package format and the design workflow                                |
| `docs/`               | Architecture, access-control model and decisions                                                          |

## Quick start

Requires Node 22 (see `.nvmrc`).

```bash
npm ci
npm run dev:api      # API on http://127.0.0.1:8787 with the demo enterprise
npm run dev:web      # web app on http://localhost:5173 (proxies /api to the API)
```

Pick a member in **"Radim kao"** to act as them. Try releasing a milestone as `kenan` (the engineer who
attested it): the server refuses with `SOD_ATTESTOR_CANNOT_RELEASE`. As `lejla` (treasurer) it goes through.

MCP server for Claude Desktop or Claude Code:

```json
{
  "mcpServers": {
    "open-infrastructure": {
      "command": "npx",
      "args": ["tsx", "/path/to/open-infrastructure/packages/mcp-server/src/main.ts"],
      "env": { "OIP_ACTOR": "ingrid" }
    }
  }
}
```

Contracts on a local chain:

```bash
npm run test:contracts                       # 15 Hardhat tests
npx hardhat node                             # in packages/contracts
npm run deploy:local -w @oip/contracts       # deploys tEUR + escrow locally; refuses chain id 1
```

## Tests and CI

```bash
npm run ci           # format, lint, typecheck, all tests with coverage gates, contracts, build, prod audit
npm run test:policy  # only the RBAC / ABAC / SoD suite
```

GitHub Actions runs the same steps as separate required jobs (`quality`, `policy`, `test`, `contracts`,
`build`, `audit`). The CD workflow builds release artifacts on `main` after CI passes; it deploys nothing.
Coverage gates: 85 % lines/functions/statements, 75 % branches (currently ≈96 % / 92 % overall).

## How access control works

Every request is evaluated as **deny-overrides**: RBAC must grant the action through an _effective_ role,
then every ABAC and separation-of-duties rule that applies must pass, and all failing reasons are returned.

- **Effective role** = role held **and** identity verified **and**, for licensed roles, a valid
  qualification in the site's jurisdiction (e.g. electrical license in BA).
- **ABAC** examples: sanctions screening and blocked jurisdictions, enhanced KYC for ≥ 100 000 €, conflict
  of interest with vendors, treasury limit of 250 000 € per release, attestation role must match the
  milestone, evidence types tied to attester roles, surveillance access needs board role + purpose + case.
- **Readiness gates**: categories need capabilities to be submitted and to be released (e.g. any release
  needs `financial_infrastructure`; surveillance needs `cybersecurity` and a privacy impact assessment).
- **Separation of duties**: proposer cannot attest, manage, procure or release their own project; attestor
  and readiness confirmer cannot release; one attestation per person per milestone; auditors are
  independent; nobody administers their own roles.

The full rule list is served at `GET /api/policy/rules`, shown in the web app and documented in
[`docs/access-control.md`](docs/access-control.md).

## Prototype shortcuts (replace before real use)

- **Sign-in**: the `x-oip-actor` header stands in for OIDC (people) / SIWE (wallets). The API binds to
  `127.0.0.1` by default for that reason.
- **Storage**: in memory; restart resets to seed data. Next step is Postgres with the ledger as an
  append-only table.
- **Escrow**: the API uses an in-memory escrow adapter with the same rules as `ProposalEscrow.sol`.
  Wiring the adapter to the contract on a testnet is the next step.
- **KYC / sanctions / licenses** are attributes on seed members, not live checks with a provider.
- **Geometry** is 2-D footprints plus height; CAD/BIM (IFC) import is not built yet.

## License

Apache-2.0
