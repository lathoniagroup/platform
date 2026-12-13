import { z } from 'zod';
import {
  DEVICE_TEST_SUITE,
  ENERGY_CLASSES,
  PROJECT_CATEGORIES,
  ROLES,
  type ProjectManifest,
} from '../types.js';

const cents = z.number().int().nonnegative();
const rect = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive(),
  depth: z.number().positive(),
});

/** Standard layout of a project package (OIP-<parcel>-<n>.zip). */
export const REQUIRED_PACKAGE_PATHS = [
  'manifest.json',
  '01-concept/',
  '02-architecture/',
  '03-engineering/',
  '04-visualization/',
  '05-sustainability/',
  '06-validation/',
  '07-financial/',
  '08-maintenance/',
  '09-security/',
  'PROJECT_REPORT.pdf',
] as const;

export const manifestSchema = z
  .object({
    schemaVersion: z.literal('oip/1'),
    title: z.string().min(3).max(140),
    summary: z.string().min(20).max(4000),
    category: z.enum(PROJECT_CATEGORIES),
    parcelId: z.string().regex(/^[A-Z]-\d{2}$/, 'parcel id like A-01'),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, 'semver'),
    authors: z.array(z.object({ name: z.string().min(1), actorId: z.string().optional() })).min(1),
    files: z.array(z.string().min(1)).min(1),
    geometry: z.object({
      footprint: rect,
      heightM: z.number().positive(),
      floorLoadKnPerM2: z.number().nonnegative(),
      electricalDemandKw: z.number().nonnegative(),
      waterDemandM3PerDay: z.number().nonnegative(),
    }),
    materials: z.array(
      z.object({ materialId: z.string().min(1), quantity: z.number().positive() }),
    ),
    sustainability: z.object({
      energyClass: z.enum(ENERGY_CLASSES),
      renewableShare: z.number().min(0).max(1),
    }),
    safety: z.object({
      maxOccupancy: z.number().int().nonnegative(),
      fireExits: z.number().int().nonnegative(),
    }),
    device: z
      .object({
        isDevice: z.boolean(),
        declaredTests: z.partialRecord(z.enum(DEVICE_TEST_SUITE), z.enum(['pass', 'fail'])),
      })
      .optional(),
    costs: z.object({
      construction: cents,
      equipment: cents,
      marketing: cents,
      management: cents,
      contingency: cents,
      other: cents,
    }),
    requestedFunding: cents.positive(),
    milestones: z
      .array(
        z.object({
          title: z.string().min(3),
          amount: cents.positive(),
          requiredAttestations: z.array(z.enum(ROLES)).min(1),
        }),
      )
      .min(1)
      .max(20),
    vendors: z.array(z.string().min(1)),
    marketingPlan: z
      .object({ channels: z.array(z.string().min(1)).min(1), launchBudget: cents })
      .optional(),
  })
  .strict();

export type ManifestParseResult =
  | { ok: true; manifest: ProjectManifest }
  | { ok: false; issues: Array<{ path: string; message: string }> };

export function parseManifest(input: unknown): ManifestParseResult {
  const r = manifestSchema.safeParse(input);
  if (r.success) return { ok: true, manifest: r.data as ProjectManifest };
  return {
    ok: false,
    issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  };
}
