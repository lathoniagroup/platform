import { Enterprise, type EnterpriseOptions, type EnterpriseSeed } from '../enterprise.js';
import { foundationActors, foundationEvidence, genesisActors } from './actors.js';
import { MATERIAL_CATALOG, LIVING_CENTER } from './site.js';
import {
  electricalDistributionManifest,
  gantryV11Manifest,
  wildCoffeeManifest,
} from './manifests.js';

export function genesisSeed(): EnterpriseSeed {
  return { site: LIVING_CENTER, catalog: MATERIAL_CATALOG, actors: genesisActors() };
}

/** Foundation reached: lawyer, accountant, treasurer, auditor and company registration in place. */
export function foundationSeed(): EnterpriseSeed {
  return {
    site: LIVING_CENTER,
    catalog: MATERIAL_CATALOG,
    actors: [...genesisActors(), ...foundationActors()],
    evidence: foundationEvidence(),
    pentestAuthorizations: [],
  };
}

/**
 * Demo enterprise used by the API and web app: Foundation state, an electrical project in
 * execution (capital locked in escrow), the gantry upgrade in voting and the café awaiting vote.
 */
export async function createDemoEnterprise(opts: EnterpriseOptions = {}): Promise<Enterprise> {
  const e = new Enterprise(foundationSeed(), opts);
  const elec = e.submitProposal('ingrid', electricalDistributionManifest());
  e.castVote('dario', elec.id, 'yes');
  e.castVote('noura', elec.id, 'yes');
  e.castVote('haruto', elec.id, 'no');
  e.closeVote('dario', elec.id);
  e.pledge('haruto', elec.id, 200_000_00);
  e.pledge('noura', elec.id, 85_000_00);
  await e.lockCapital('lejla', elec.id);
  e.assignExecutionTeam('dario', elec.id, {
    projectManagerId: 'sara',
    procurementLeadId: 'adnan',
    contractorAgency: 'Lokalna agencija za radnike — Sarajevo',
  });
  e.confirmReadiness('noura', elec.id);
  e.attestMilestone('kenan', elec.id, 0, 'electrical_engineer', 'oip://evidence/elec-m0.pdf');
  await e.releaseMilestone('lejla', elec.id, 0);

  const gantry = e.submitProposal('ingrid', gantryV11Manifest());
  e.castVote('dario', gantry.id, 'yes');

  e.submitProposal('haruto', wildCoffeeManifest());
  return e;
}
