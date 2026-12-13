# Architecture

```
 Claude / any MCP client ──► packages/mcp-server ─┐
                                                   ├─► packages/core  ── Enterprise service
 Browser (apps/web, CDS) ──► packages/api ────────┘      │  policy engine (RBAC/ABAC/SoD)
                                                          │  readiness engine (state machine)
                                                          │  validation pipeline (6 stages)
                                                          │  voting, finance (40 % gross margin)
                                                          │  hash-chained ledger
                                                          └─► EscrowAdapter ──► ProposalEscrow.sol
```

## Principles

1. **One gate.** Every state change calls `enforce()` in `packages/core`. The API and MCP server contain
   no authorization logic of their own, so both surfaces behave the same.
2. **Readiness is computed, never stored.** Capabilities are derived from people (effective roles) and
   evidence every time. When a license or inspection expires or is revoked, dependent capabilities and the
   enterprise state drop back automatically, and releases for categories that need them stop.
3. **Money follows the vote, readiness and attestations.** Proposal lifecycle:
   `submitted → (validation_failed | voting) → (rejected | approved) → capital_locked → in_execution →
(completed | cancelled)`. Funds are released one milestone at a time, in order, after every required
   attestation, by someone who did not attest, did not confirm readiness and did not propose.
4. **Everything is on the record.** Each action is appended to a SHA-256 hash chain; `GET /api/ledger`
   verifies it. Surveillance footage access and pentests are logged with purpose and target.
5. **The contract mirrors the service.** `ProposalEscrow.sol` enforces the same lifecycle and separation of
   duties on-chain so a compromised API cannot move funds alone.

## Decisions taken for the prototype

| Topic       | Choice                                              | Why                                                                  |
| ----------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| Language    | TypeScript (strict) across core, API, MCP and web   | One domain model, shared types                                       |
| Money       | Integer euro cents                                  | No floating-point rounding                                           |
| Margin rule | Gross margin: funding ≥ cost / (1 − 0.40)           | "40 % margin" read as margin, not markup; both are shown             |
| Voting      | Share-weighted, 30 % quorum, > 50 % of yes+no, 72 h | Simple, configurable in `config.ts`                                  |
| API         | Fastify 5                                           | Fast, good test injection                                            |
| Contracts   | Solidity 0.8.28, OpenZeppelin 5, Hardhat            | Mature tooling; compiled with solc-js so CI needs no binary download |
| UI          | React 19.1 + Coinbase Design System 9.30            | As requested                                                         |
| MCP         | Official TypeScript SDK, stdio                      | Works with Claude Desktop and Claude Code                            |
