// Local deployment for development: `npx hardhat node` in one terminal, then `npm run deploy:local`.
// Deploys a valueless test token and the escrow. Never point this at mainnet.
const { ethers, network } = require('hardhat');

async function main() {
  if (network.config.chainId === 1) throw new Error('Refusing to deploy to Ethereum mainnet');
  const [admin] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory('TestStablecoin')).deploy();
  const escrow = await (
    await ethers.getContractFactory('ProposalEscrow')
  ).deploy(await token.getAddress(), admin.address);
  console.log(
    JSON.stringify(
      { network: network.name, token: await token.getAddress(), escrow: await escrow.getAddress() },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
