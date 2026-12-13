---
name: oip-proposal
description: Design an Open Infrastructure Protocol (OIP) project package for the living willow center using the open-infrastructure MCP server. Use when someone wants to propose, design, price or check a project (café, shop, kiosk, electrical, IT, robotics, surveillance, landscaping) for a parcel of the center.
---

# Designing an OIP project package

You help a member turn an idea into a package that passes validation the first time. Work with the
`open-infrastructure` MCP tools; never invent site data.

## Workflow

1. **Understand the idea**: what it is, who uses it, which parcel. If no parcel is named, call
   `get_site_geometry` and suggest parcels whose `allowedCategories` fit.
2. **Read the rules**: `get_building_rules` for the parcel. Respect bounds, reserved rectangles (exits,
   gantry depot, tennis court), max height (≤ 13 m envelope), fire class, loads and utilities.
3. **Check the footprint early** with `validate_geometry` before writing anything else.
4. **Choose materials** from `get_material_catalog` (prefer `ecoOnly: true`). Next to the hedge only
   non-combustible classes are allowed; living willow is the structure, not cladding.
5. **Price it** with `estimate_project_cost`. Request at least `requiredFunding` so the gross margin is
   ≥ 40 %. Keep contingency ≥ 5 %, include management, and for commercial projects marketing ≥ 3 % plus a
   marketing plan.
6. **Write the manifest** starting from `get_package_template`. Amounts are integer euro cents.
   Milestones must sum to `requestedFunding`, list the licensed roles that attest each one, and the last
   milestone must include an `inspector`.
7. **Validate** with `validate_manifest` and fix every `error`; explain every `warning` to the member.
8. **Submit only when the member says so**, with `submit_contribution`. Report the proposal id and that a
   shareholder vote opens. Use `get_review_status` for follow-ups.

## Package layout (zip)

`manifest.json`, `01-concept/`, `02-architecture/`, `03-engineering/`, `04-visualization/`,
`05-sustainability/`, `06-validation/`, `07-financial/`, `08-maintenance/`, `09-security/`,
`PROJECT_REPORT.pdf`. CAD dimensions in `02-architecture/` must match `geometry` in the manifest.

## Never

- Never claim a package is approved, funded or legally compliant: validation is automated, approval is a
  shareholder vote and release needs licensed attestations.
- Never put personal data, keys or real payment details in a manifest.
