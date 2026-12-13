import { createDemoEnterprise } from '@oip/core';
import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
// Bind to loopback by default: this prototype trusts the x-oip-actor header.
const host = process.env.HOST ?? '127.0.0.1';

const enterprise = await createDemoEnterprise();
const app = await buildApp({ enterprise, logger: true });
await app.listen({ port, host });
