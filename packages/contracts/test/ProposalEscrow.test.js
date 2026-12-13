const { expect } = require('chai');
const { ethers } = require('hardhat');

const id = ethers.id('OIP-T01-00001');
const role = (r) => ethers.id(r);
const ELECTRICAL = role('ELECTRICAL_ENGINEER');
const INSPECTOR = role('INSPECTOR');

// Amounts in tEUR cents (2 decimals). Mirrors the electrical reference proposal.
const AMOUNTS = [8_550_000n, 11_400_000n, 8_550_000n];
const ROLES = [[ELECTRICAL], [ELECTRICAL], [ELECTRICAL, INSPECTOR]];
const TARGET = AMOUNTS.reduce((a, b) => a + b, 0n);

async function deploy() {
  const [
    admin,
    governor,
    governor2,
    treasurer,
    guardian,
    proposer,
    beneficiary,
    engineer,
    inspector,
    backerA,
    backerB,
    outsider,
  ] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory('TestStablecoin')).deploy();
  const escrow = await (
    await ethers.getContractFactory('ProposalEscrow')
  ).deploy(await token.getAddress(), admin.address);
  await escrow.grantRole(await escrow.GOVERNOR_ROLE(), governor.address);
  await escrow.grantRole(await escrow.GOVERNOR_ROLE(), governor2.address);
  await escrow.grantRole(await escrow.TREASURER_ROLE(), treasurer.address);
  await escrow.grantRole(await escrow.GUARDIAN_ROLE(), guardian.address);
  await escrow.grantRole(ELECTRICAL, engineer.address);
  await escrow.grantRole(INSPECTOR, inspector.address);
  for (const b of [backerA, backerB]) {
    await token.mint(b.address, 50_000_000n);
    await token.connect(b).approve(await escrow.getAddress(), ethers.MaxUint256);
  }
  return {
    token,
    escrow,
    admin,
    governor,
    governor2,
    treasurer,
    guardian,
    proposer,
    beneficiary,
    engineer,
    inspector,
    backerA,
    backerB,
    outsider,
  };
}

async function funded() {
  const f = await deploy();
  await f.escrow
    .connect(f.governor)
    .createProject(id, f.proposer.address, f.beneficiary.address, AMOUNTS, ROLES);
  await f.escrow.connect(f.backerA).deposit(id, 20_000_000n);
  await f.escrow.connect(f.backerB).deposit(id, TARGET - 20_000_000n);
  return f;
}

async function executing() {
  const f = await funded();
  await f.escrow.connect(f.governor).confirmReadiness(id);
  return f;
}

describe('ProposalEscrow', () => {
  describe('creation', () => {
    it('only a governor records approved proposals, with valid milestones', async () => {
      const f = await deploy();
      await expect(
        f.escrow
          .connect(f.outsider)
          .createProject(id, f.proposer.address, f.beneficiary.address, AMOUNTS, ROLES),
      ).to.be.revertedWithCustomError(f.escrow, 'AccessControlUnauthorizedAccount');
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.proposer.address, f.beneficiary.address, [1n], []),
      ).to.be.revertedWithCustomError(f.escrow, 'InvalidInput');
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.proposer.address, f.beneficiary.address, [0n], [[ELECTRICAL]]),
      ).to.be.revertedWithCustomError(f.escrow, 'InvalidInput');
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.proposer.address, f.beneficiary.address, [1n], [[]]),
      ).to.be.revertedWithCustomError(f.escrow, 'InvalidInput');
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.governor.address, f.beneficiary.address, [1n], [[ELECTRICAL]]),
      ).to.be.revertedWithCustomError(f.escrow, 'ProposerConflict');
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.proposer.address, f.beneficiary.address, AMOUNTS, ROLES),
      )
        .to.emit(f.escrow, 'ProjectCreated')
        .withArgs(id, f.proposer.address, f.beneficiary.address, TARGET);
      await expect(
        f.escrow
          .connect(f.governor)
          .createProject(id, f.proposer.address, f.beneficiary.address, AMOUNTS, ROLES),
      ).to.be.revertedWithCustomError(f.escrow, 'ProjectExists');
      expect(await f.escrow.milestoneCount(id)).to.equal(3n);
    });

    it('rejects a zero asset or admin', async () => {
      const F = await ethers.getContractFactory('ProposalEscrow');
      await expect(
        F.deploy(ethers.ZeroAddress, (await ethers.getSigners())[0].address),
      ).to.be.revertedWithCustomError(F, 'InvalidInput');
    });
  });

  describe('funding and locking', () => {
    it('locks funds in the contract once the target is reached, not before', async () => {
      const f = await deploy();
      await f.escrow
        .connect(f.governor)
        .createProject(id, f.proposer.address, f.beneficiary.address, AMOUNTS, ROLES);
      await expect(f.escrow.connect(f.backerA).deposit(id, 0n)).to.be.revertedWithCustomError(
        f.escrow,
        'InvalidInput',
      );
      await f.escrow.connect(f.backerA).deposit(id, 10_000_000n);
      expect((await f.escrow.project(id)).status).to.equal(1n); // Funding
      await expect(f.escrow.connect(f.backerB).deposit(id, TARGET)).to.be.revertedWithCustomError(
        f.escrow,
        'OverTarget',
      );
      await expect(f.escrow.connect(f.backerB).deposit(id, TARGET - 10_000_000n))
        .to.emit(f.escrow, 'FundsLocked')
        .withArgs(id, TARGET);
      expect(await f.token.balanceOf(await f.escrow.getAddress())).to.equal(TARGET);
      expect(await f.token.balanceOf(f.beneficiary.address)).to.equal(0n);
      await expect(f.escrow.connect(f.backerA).deposit(id, 1n)).to.be.revertedWithCustomError(
        f.escrow,
        'WrongStatus',
      );
    });

    it('deposits to unknown projects fail', async () => {
      const f = await deploy();
      await expect(
        f.escrow.connect(f.backerA).deposit(ethers.id('nope'), 1n),
      ).to.be.revertedWithCustomError(f.escrow, 'WrongStatus');
    });
  });

  describe('readiness and attestations', () => {
    it('money cannot move before readiness is confirmed by a governor who is not the proposer', async () => {
      const f = await funded();
      await expect(
        f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'WrongStatus');
      await expect(
        f.escrow.connect(f.treasurer).releaseMilestone(id, 0),
      ).to.be.revertedWithCustomError(f.escrow, 'WrongStatus');
      await expect(f.escrow.connect(f.outsider).confirmReadiness(id)).to.be.revertedWithCustomError(
        f.escrow,
        'AccessControlUnauthorizedAccount',
      );
      await expect(f.escrow.connect(f.governor).confirmReadiness(id)).to.emit(
        f.escrow,
        'ReadinessConfirmed',
      );
      await expect(f.escrow.connect(f.governor).confirmReadiness(id)).to.be.revertedWithCustomError(
        f.escrow,
        'WrongStatus',
      );
    });

    it('a proposer holding the governor role still cannot confirm their own project', async () => {
      const f = await deploy();
      await f.escrow.grantRole(await f.escrow.GOVERNOR_ROLE(), f.proposer.address);
      await f.escrow
        .connect(f.governor)
        .createProject(id, f.proposer.address, f.beneficiary.address, [100n], [[INSPECTOR]]);
      await f.escrow.connect(f.backerA).deposit(id, 100n);
      await expect(f.escrow.connect(f.proposer).confirmReadiness(id)).to.be.revertedWithCustomError(
        f.escrow,
        'ProposerConflict',
      );
    });

    it('enforces role, requirement, order and one attestation per person', async () => {
      const f = await executing();
      await expect(f.escrow.connect(f.outsider).attest(id, 0, ELECTRICAL, ethers.ZeroHash))
        .to.be.revertedWithCustomError(f.escrow, 'MissingRole')
        .withArgs(ELECTRICAL);
      await expect(f.escrow.connect(f.inspector).attest(id, 0, INSPECTOR, ethers.ZeroHash))
        .to.be.revertedWithCustomError(f.escrow, 'RoleNotRequired')
        .withArgs(INSPECTOR);
      await expect(f.escrow.connect(f.engineer).attest(id, 1, ELECTRICAL, ethers.ZeroHash))
        .to.be.revertedWithCustomError(f.escrow, 'MilestoneOutOfOrder')
        .withArgs(0n);
      await expect(f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.id('evidence')))
        .to.emit(f.escrow, 'Attested')
        .withArgs(id, 0n, ELECTRICAL, f.engineer.address, ethers.id('evidence'));
      await expect(
        f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'AlreadyAttested');
    });

    it('the same person cannot fill two roles on one milestone', async () => {
      const f = await executing();
      await f.escrow.grantRole(INSPECTOR, f.engineer.address);
      for (const i of [0, 1]) {
        await f.escrow.connect(f.engineer).attest(id, i, ELECTRICAL, ethers.ZeroHash);
        await f.escrow.connect(f.treasurer).releaseMilestone(id, i);
      }
      await f.escrow.connect(f.engineer).attest(id, 2, ELECTRICAL, ethers.ZeroHash);
      await expect(
        f.escrow.connect(f.engineer).attest(id, 2, INSPECTOR, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'AlreadyAttested');
    });

    it('the proposer cannot attest even with the role', async () => {
      const f = await executing();
      await f.escrow.grantRole(ELECTRICAL, f.proposer.address);
      await expect(
        f.escrow.connect(f.proposer).attest(id, 0, ELECTRICAL, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'ProposerConflict');
    });
  });

  describe('milestone release', () => {
    it('releases each milestone to the beneficiary only after all attestations', async () => {
      const f = await executing();
      await expect(f.escrow.connect(f.treasurer).releaseMilestone(id, 0))
        .to.be.revertedWithCustomError(f.escrow, 'AttestationsMissing')
        .withArgs(ELECTRICAL);
      await f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash);
      await expect(
        f.escrow.connect(f.outsider).releaseMilestone(id, 0),
      ).to.be.revertedWithCustomError(f.escrow, 'AccessControlUnauthorizedAccount');
      await expect(
        f.escrow.connect(f.treasurer).releaseMilestone(id, 1),
      ).to.be.revertedWithCustomError(f.escrow, 'MilestoneOutOfOrder');
      await expect(f.escrow.connect(f.treasurer).releaseMilestone(id, 0))
        .to.emit(f.escrow, 'MilestoneReleased')
        .withArgs(id, 0n, AMOUNTS[0], f.treasurer.address);
      expect(await f.token.balanceOf(f.beneficiary.address)).to.equal(AMOUNTS[0]);

      await f.escrow.connect(f.engineer).attest(id, 1, ELECTRICAL, ethers.ZeroHash);
      await f.escrow.connect(f.treasurer).releaseMilestone(id, 1);
      await f.escrow.connect(f.engineer).attest(id, 2, ELECTRICAL, ethers.ZeroHash);
      await expect(f.escrow.connect(f.treasurer).releaseMilestone(id, 2))
        .to.be.revertedWithCustomError(f.escrow, 'AttestationsMissing')
        .withArgs(INSPECTOR);
      await f.escrow.connect(f.inspector).attest(id, 2, INSPECTOR, ethers.ZeroHash);
      await expect(f.escrow.connect(f.treasurer).releaseMilestone(id, 2))
        .to.emit(f.escrow, 'Completed')
        .withArgs(id);

      const p = await f.escrow.project(id);
      expect(p.status).to.equal(4n); // Completed
      expect(p.released).to.equal(TARGET);
      expect(await f.token.balanceOf(f.beneficiary.address)).to.equal(TARGET);
      expect(await f.token.balanceOf(await f.escrow.getAddress())).to.equal(0n);
      expect((await f.escrow.milestone(id, 2)).released).to.equal(true);
    });

    it('separation of duties: attestor, readiness confirmer and proposer cannot release', async () => {
      const f = await executing();
      await f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash);
      const T = await f.escrow.TREASURER_ROLE();
      for (const who of [f.engineer, f.governor, f.proposer]) {
        await f.escrow.grantRole(T, who.address);
        await expect(f.escrow.connect(who).releaseMilestone(id, 0)).to.be.revertedWithCustomError(
          f.escrow,
          'SeparationOfDuties',
        );
      }
    });
  });

  describe('cancellation and refunds', () => {
    it('refunds unreleased funds pro rata and only once', async () => {
      const f = await executing();
      await f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash);
      await f.escrow.connect(f.treasurer).releaseMilestone(id, 0);
      await expect(f.escrow.connect(f.outsider).cancel(id, 'x')).to.be.revertedWithCustomError(
        f.escrow,
        'NotAuthorized',
      );
      await expect(f.escrow.connect(f.backerA).claimRefund(id)).to.be.revertedWithCustomError(
        f.escrow,
        'WrongStatus',
      );
      await expect(f.escrow.connect(f.guardian).cancel(id, 'Supplier insolvency')).to.emit(
        f.escrow,
        'Cancelled',
      );
      await expect(f.escrow.connect(f.governor).cancel(id, 'again')).to.be.revertedWithCustomError(
        f.escrow,
        'WrongStatus',
      );

      const remaining = TARGET - AMOUNTS[0];
      const aBefore = await f.token.balanceOf(f.backerA.address);
      await f.escrow.connect(f.backerA).claimRefund(id);
      const expectedA = (20_000_000n * remaining) / TARGET;
      expect((await f.token.balanceOf(f.backerA.address)) - aBefore).to.equal(expectedA);
      await expect(f.escrow.connect(f.backerA).claimRefund(id)).to.be.revertedWithCustomError(
        f.escrow,
        'NothingToRefund',
      );
      await f.escrow.connect(f.backerB).claimRefund(id);
      // Only integer rounding dust may remain.
      expect(await f.token.balanceOf(await f.escrow.getAddress())).to.be.lessThan(2n);
      await expect(
        f.escrow.connect(f.engineer).attest(id, 1, ELECTRICAL, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'WrongStatus');
    });

    it('a governor can cancel during funding; completed projects cannot be cancelled', async () => {
      const f = await deploy();
      await f.escrow
        .connect(f.governor)
        .createProject(id, f.proposer.address, f.beneficiary.address, [100n], [[INSPECTOR]]);
      await f.escrow.connect(f.backerA).deposit(id, 40n);
      await f.escrow.connect(f.governor).cancel(id, 'not funded');
      await f.escrow.connect(f.backerA).claimRefund(id);
      expect(await f.token.balanceOf(await f.escrow.getAddress())).to.equal(0n);

      const id2 = ethers.id('second');
      await f.escrow
        .connect(f.governor)
        .createProject(id2, f.proposer.address, f.beneficiary.address, [100n], [[INSPECTOR]]);
      await f.escrow.connect(f.backerA).deposit(id2, 100n);
      await f.escrow.connect(f.governor2).confirmReadiness(id2);
      await f.escrow.connect(f.inspector).attest(id2, 0, INSPECTOR, ethers.ZeroHash);
      await f.escrow.connect(f.treasurer).releaseMilestone(id2, 0);
      await expect(f.escrow.connect(f.governor).cancel(id2, 'late')).to.be.revertedWithCustomError(
        f.escrow,
        'WrongStatus',
      );
    });

    it('refunds are protected against re-entrancy', async () => {
      const [admin, governor, , proposer, beneficiary, backer] = await ethers.getSigners();
      const token = await (await ethers.getContractFactory('ReentrantToken')).deploy();
      const escrow = await (
        await ethers.getContractFactory('ProposalEscrow')
      ).deploy(await token.getAddress(), admin.address);
      await escrow.grantRole(await escrow.GOVERNOR_ROLE(), governor.address);
      await escrow
        .connect(governor)
        .createProject(id, proposer.address, beneficiary.address, [100n], [[INSPECTOR]]);
      await token.mint(backer.address, 100n);
      await token.connect(backer).approve(await escrow.getAddress(), 100n);
      await escrow.connect(backer).deposit(id, 100n);
      await escrow.connect(governor).cancel(id, 'test');
      await token.arm(await escrow.getAddress(), id);
      await expect(escrow.connect(backer).claimRefund(id)).to.be.revertedWithCustomError(
        escrow,
        'ReentrancyGuardReentrantCall',
      );
    });
  });

  describe('emergency pause', () => {
    it('a guardian can pause deposits, attestations and releases', async () => {
      const f = await executing();
      await expect(f.escrow.connect(f.outsider).pause()).to.be.revertedWithCustomError(
        f.escrow,
        'AccessControlUnauthorizedAccount',
      );
      await f.escrow.connect(f.guardian).pause();
      await expect(
        f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash),
      ).to.be.revertedWithCustomError(f.escrow, 'EnforcedPause');
      await expect(
        f.escrow.connect(f.treasurer).releaseMilestone(id, 0),
      ).to.be.revertedWithCustomError(f.escrow, 'EnforcedPause');
      await f.escrow.connect(f.guardian).unpause();
      await f.escrow.connect(f.engineer).attest(id, 0, ELECTRICAL, ethers.ZeroHash);
    });
  });
});
