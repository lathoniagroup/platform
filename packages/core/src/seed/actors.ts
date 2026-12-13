import type { Actor, ActorAttributes, Evidence, Qualification, Role } from '../types.js';

/**
 * Fictional demo personas. No real people. Licences are issued for the site jurisdiction (BA),
 * because licensed roles are only effective with a licence valid where the work happens.
 */
const LONG = '2030-12-31T00:00:00.000Z';

function lic(kind: Qualification['kind'], validUntil = LONG): Qualification {
  return { kind, issuer: 'Demo licensing authority', jurisdiction: 'BA', validUntil };
}

function attrs(p: Partial<ActorAttributes>): ActorAttributes {
  return {
    identityVerified: true,
    identityVerifiedBy: 'marko',
    kycLevel: 'basic',
    jurisdiction: 'BA',
    sanctionsScreened: true,
    ethicsAttested: true,
    qualifications: [],
    shares: 0,
    declaredInterests: [],
    ...p,
  };
}

function actor(id: string, displayName: string, roles: Role[], p: Partial<ActorAttributes>): Actor {
  return { id, displayName, roles, attributes: attrs(p) };
}

/** Enterprise right after founding: founder, two board members, compliance — nothing unlocked yet. */
export function genesisActors(): Actor[] {
  return [
    actor('dario', 'Dario (osnivač)', ['founder', 'management_board', 'shareholder'], {
      kycLevel: 'enhanced',
      shares: 400_000,
    }),
    actor('noura', 'Noura Al-Harbi', ['management_board', 'shareholder'], {
      jurisdiction: 'SA',
      kycLevel: 'enhanced',
      shares: 200_000,
    }),
    actor('haruto', 'Haruto Sato', ['shareholder', 'investor', 'contributor'], {
      jurisdiction: 'JP',
      kycLevel: 'enhanced',
      shares: 150_000,
    }),
    actor('ingrid', 'Ingrid Berg', ['shareholder', 'contributor'], {
      jurisdiction: 'NO',
      shares: 50_000,
    }),
    actor('marko', 'Marko (compliance)', ['compliance_officer'], { identityVerifiedBy: 'dario' }),
    actor('guest', 'Neverifikovani saradnik', ['contributor'], {
      identityVerified: false,
      identityVerifiedBy: undefined,
      kycLevel: 'none',
      sanctionsScreened: false,
      ethicsAttested: false,
      jurisdiction: 'DE',
    }),
  ];
}

/** Officers and engineers that join during Foundation / Infrastructure. */
export function foundationActors(): Actor[] {
  return [
    actor('amira', 'Amira (pravnica)', ['lawyer'], { qualifications: [lic('bar_admission')] }),
    actor('emir', 'Emir (računovođa)', ['accountant'], {
      qualifications: [lic('certified_accountant')],
    }),
    actor('lejla', 'Lejla (blagajnica)', ['treasurer'], { kycLevel: 'enhanced' }),
    actor('jonas', 'Jonas Weber (revizor)', ['auditor'], {
      jurisdiction: 'DE',
      qualifications: [lic('audit_certification')],
    }),
    actor('sara', 'Sara (operativna menadžerka)', ['operations_manager'], {}),
    actor('kenan', 'Kenan (elektroinženjer)', ['electrical_engineer'], {
      qualifications: [lic('electrical_license')],
    }),
    actor('selma', 'Selma (inspektorica)', ['inspector'], {
      qualifications: [lic('inspector_license')],
    }),
    actor('adnan', 'Adnan (nabavka)', ['contributor'], {}),
  ];
}

export function foundationEvidence(): Evidence[] {
  return [
    {
      id: 'EV-0001',
      type: 'company_registration',
      attestedBy: 'amira',
      issuedAt: '2026-11-01T09:00:00.000Z',
      validUntil: LONG,
      uri: 'oip://evidence/company-registration.pdf',
    },
    {
      id: 'EV-0002',
      type: 'accounting_system_audited',
      attestedBy: 'emir',
      issuedAt: '2026-11-05T09:00:00.000Z',
      validUntil: '2027-11-05T09:00:00.000Z',
      uri: 'oip://evidence/accounting-audit.pdf',
    },
    {
      id: 'EV-0003',
      type: 'bank_account_opened',
      attestedBy: 'emir',
      issuedAt: '2026-11-06T09:00:00.000Z',
      validUntil: LONG,
      uri: 'oip://evidence/bank-account.pdf',
    },
  ];
}
