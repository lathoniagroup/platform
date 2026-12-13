import { useState } from 'react';
import { Box, HStack, VStack } from '@coinbase/cds-web/layout';
import { TextBody, TextCaption, TextHeadline } from '@coinbase/cds-web/typography';
import { Select, SelectOption } from '@coinbase/cds-web/controls';
import { Button } from '@coinbase/cds-web/buttons';
import { Tag } from '@coinbase/cds-web/tag';
import { api, describeError } from '../api';
import { useApi } from '../useApi';
import type { ActorView, Decision, ProposalSummary } from '../types';

const ACTIONS = [
  'proposal.submit',
  'proposal.vote',
  'proposal.pledge',
  'proposal.lock_capital',
  'proposal.confirm_readiness',
  'milestone.attest',
  'milestone.release',
  'proposal.audit',
  'proposal.cancel',
  'surveillance.footage.view',
  'security.pentest.run',
  'role.assign',
];

/** Asks the server's policy engine whether a member could act, and shows every reason. */
export function PolicyPage({ actors }: { actors: ActorView[] }) {
  const { data: proposals } = useApi<ProposalSummary[]>('/api/proposals', 0);
  const { data: rules } = useApi<Array<{ id: string; description: string }>>(
    '/api/policy/rules',
    0,
  );
  const [actorId, setActorId] = useState('kenan');
  const [action, setAction] = useState('milestone.release');
  const [proposalId, setProposalId] = useState('');
  const [decision, setDecision] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    try {
      setError(null);
      setDecision(
        await api<Decision>('/api/policy/decide', undefined, {
          actorId,
          action,
          ...(proposalId ? { proposalId } : {}),
        }),
      );
    } catch (e) {
      setError(describeError(e));
    }
  };

  return (
    <VStack gap={3}>
      <Box background="bg" padding={3} borderRadius={400} bordered>
        <VStack gap={2}>
          <TextHeadline as="h2">
            Simulator pravila (RBAC + ABAC + razdvajanje dužnosti)
          </TextHeadline>
          <HStack gap={2} flexWrap="wrap" alignItems="flex-end">
            <Box width={220}>
              <Select
                label="Član"
                value={actorId}
                valueLabel={actorId}
                onChange={(v: string) => setActorId(v)}
              >
                {actors.map((a) => (
                  <SelectOption key={a.id} value={a.id} title={a.displayName} />
                ))}
              </Select>
            </Box>
            <Box width={260}>
              <Select
                label="Radnja"
                value={action}
                valueLabel={action}
                onChange={(v: string) => setAction(v)}
              >
                {ACTIONS.map((a) => (
                  <SelectOption key={a} value={a} title={a} />
                ))}
              </Select>
            </Box>
            <Box width={260}>
              <Select
                label="Prijedlog"
                value={proposalId}
                valueLabel={proposalId || 'bez prijedloga'}
                onChange={(v: string) => setProposalId(v)}
              >
                <SelectOption value="" title="bez prijedloga" />
                {(proposals ?? []).map((p) => (
                  <SelectOption key={p.id} value={p.id} title={`${p.id} · ${p.title}`} />
                ))}
              </Select>
            </Box>
            <Button onClick={ask}>Provjeri</Button>
          </HStack>
          {error && <TextBody color="fgNegative">{error}</TextBody>}
          {decision && (
            <VStack gap={1}>
              <Tag colorScheme={decision.allowed ? 'green' : 'red'} emphasis="high">
                {decision.allowed ? 'Dozvoljeno' : 'Odbijeno'}
              </Tag>
              {decision.allowed && <TextBody>Kroz ulogu: {decision.via.join(', ')}</TextBody>}
              {decision.reasons.map((r) => (
                <TextBody key={r} color="fgNegative">
                  {r}
                </TextBody>
              ))}
              <TextCaption color="fgMuted">
                Provjerena pravila: {decision.evaluatedRules.join(', ')}
              </TextCaption>
            </VStack>
          )}
        </VStack>
      </Box>
      <Box background="bg" padding={3} borderRadius={400} bordered>
        <VStack gap={1}>
          <TextHeadline as="h2">Sva pravila</TextHeadline>
          {(rules ?? []).map((r) => (
            <TextCaption key={r.id}>
              <strong>{r.id}</strong> — {r.description}
            </TextCaption>
          ))}
        </VStack>
      </Box>
    </VStack>
  );
}
