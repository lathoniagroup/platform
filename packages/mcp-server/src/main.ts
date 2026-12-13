#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createDemoEnterprise } from '@oip/core';
import { createOipServer } from './server.js';

// Local prototype: runs against the seeded demo enterprise in memory. Submissions are not
// persisted. OIP_ACTOR picks the member the assistant acts for (default: a verified contributor).
const enterprise = await createDemoEnterprise();
const server = createOipServer({ enterprise, actorId: process.env.OIP_ACTOR ?? 'ingrid' });
await server.connect(new StdioServerTransport());
