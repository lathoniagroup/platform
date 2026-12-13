// Regenerates docs/access-control.md from the policy engine itself: `npx tsx scripts/gen-access-doc.ts`.
import { writeFileSync } from 'node:fs';
import {
  CAPABILITIES,
  CATEGORY_RELEASE_REQUIREMENTS,
  CATEGORY_SUBMIT_REQUIREMENTS,
  PUBLIC_ACTIONS,
  ROLE_PERMISSIONS,
  ROLE_QUALIFICATION,
  STATE_REQUIREMENTS,
  describeRules,
} from '../packages/core/src/index.ts';

const lines: string[] = [
  '# Access control',
  '',
  '_Generated from `packages/core` by `scripts/gen-access-doc.ts`. Do not edit by hand._',
  '',
  'Evaluation is deny-overrides: RBAC grants an action through an effective role, then every rule below',
  'that applies must pass. All failing reasons are returned so people see everything they need to fix.',
  '',
  '## Roles and the actions they grant',
  '',
  `Public to every member: ${[...PUBLIC_ACTIONS].map((a) => `\`${a}\``).join(', ')}.`,
  '',
  '| Role | Needs qualification | Actions |',
  '| --- | --- | --- |',
];
for (const [role, actions] of Object.entries(ROLE_PERMISSIONS)) {
  const q = (ROLE_QUALIFICATION as Record<string, string | undefined>)[role];
  lines.push(
    `| \`${role}\` | ${q ? `\`${q}\`` : '—'} | ${(actions as readonly string[]).map((a) => `\`${a}\``).join(', ') || '—'} |`,
  );
}
lines.push('', '## Rules', '', '| Rule | What it enforces | Applies to |', '| --- | --- | --- |');
for (const r of describeRules())
  lines.push(
    `| \`${r.id}\` | ${r.description} | ${r.appliesTo.map((a) => `\`${a}\``).join(', ')} |`,
  );
lines.push(
  '',
  '## Capabilities (readiness engine)',
  '',
  '| Capability | Depends on | People | Evidence |',
  '| --- | --- | --- | --- |',
);
for (const c of CAPABILITIES) {
  const people = (c.requires.roles ?? []).map((r) => `${r.count}× \`${r.role}\``).join(', ') || '—';
  const deps = (c.requires.capabilities ?? []).map((d) => `\`${d}\``).join(', ') || '—';
  const ev = (c.requires.evidence ?? []).map((e) => `\`${e}\``).join(', ') || '—';
  lines.push(`| \`${c.id}\` — ${c.name} | ${deps} | ${people} | ${ev} |`);
}
lines.push('', '## Enterprise states', '', '| State | Requires |', '| --- | --- |');
for (const [s, caps] of Object.entries(STATE_REQUIREMENTS))
  lines.push(`| ${s} | ${caps.map((c) => `\`${c}\``).join(', ') || '—'} |`);
lines.push(
  '',
  '## Project categories',
  '',
  '| Category | To submit | To release funds |',
  '| --- | --- | --- |',
);
for (const [cat, sub] of Object.entries(CATEGORY_SUBMIT_REQUIREMENTS)) {
  const rel = CATEGORY_RELEASE_REQUIREMENTS[cat as keyof typeof CATEGORY_RELEASE_REQUIREMENTS];
  lines.push(
    `| \`${cat}\` | ${sub.map((c) => `\`${c}\``).join(', ') || '—'} | ${rel.map((c) => `\`${c}\``).join(', ')} |`,
  );
}
writeFileSync(new URL('../docs/access-control.md', import.meta.url), lines.join('\n') + '\n');
