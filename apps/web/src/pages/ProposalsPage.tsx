import { useState } from 'react';
import { Box, HStack, VStack } from '@coinbase/cds-web/layout';
import {
  TextBody,
  TextCaption,
  TextHeadline,
  TextLabel1,
  TextTitle3,
} from '@coinbase/cds-web/typography';
import { Button } from '@coinbase/cds-web/buttons';
import { Tag } from '@coinbase/cds-web/tag';
import { TextInput } from '@coinbase/cds-web/controls';
import { ProgressBar } from '@coinbase/cds-web/visualizations';
import { Banner } from '@coinbase/cds-web/banner';
import { api, describeError, eur } from '../api';
import { useApi } from '../useApi';
import type { ProposalDetail, ProposalSummary } from '../types';

const STATUS_LABEL: Record<string, string> = {
  submitted: 'predano',
  validation_failed: 'validacija pala',
  voting: 'glasanje',
  rejected: 'odbijeno',
  approved: 'odobreno',
  capital_locked: 'sredstva zaključana',
  in_execution: 'u izvedbi',
  completed: 'završeno',
  cancelled: 'otkazano',
};

const STATUS_COLOR: Record<string, 'green' | 'blue' | 'yellow' | 'red' | 'gray' | 'purple'> = {
  voting: 'blue',
  approved: 'green',
  capital_locked: 'purple',
  in_execution: 'purple',
  completed: 'green',
  rejected: 'red',
  validation_failed: 'red',
  cancelled: 'gray',
  submitted: 'yellow',
};

interface Props {
  actorId: string;
  version: number;
  onChanged: () => void;
}

export function ProposalsPage({ actorId, version, onChanged }: Props) {
  const { data: list, error } = useApi<ProposalSummary[]>('/api/proposals', version);
  const [selected, setSelected] = useState<string | null>(null);
  const current = selected ?? list?.[0]?.id ?? null;
  if (error) return <TextBody color="fgNegative">{error}</TextBody>;
  if (!list) return <TextBody color="fgMuted">Učitavanje…</TextBody>;
  return (
    <HStack gap={3} alignItems="flex-start" flexWrap="wrap">
      <VStack gap={1.5} width={340}>
        {list.map((p) => (
          <Box
            key={p.id}
            as="button"
            onClick={() => setSelected(p.id)}
            background={p.id === current ? 'bgPrimaryWash' : 'bg'}
            padding={2}
            borderRadius={400}
            bordered
            style={{ textAlign: 'left', cursor: 'pointer' }}
          >
            <VStack gap={1}>
              <HStack justifyContent="space-between" gap={1}>
                <TextHeadline as="span">{p.title}</TextHeadline>
                <Tag colorScheme={STATUS_COLOR[p.status] ?? 'gray'}>
                  {STATUS_LABEL[p.status] ?? p.status}
                </Tag>
              </HStack>
              <TextCaption color="fgMuted">
                {p.id} · parcela {p.parcelId} · {eur(p.requestedFunding)}
              </TextCaption>
              <ProgressBar
                progress={Math.min(1, (p.lockedAmount || p.pledgedAmount) / p.requestedFunding)}
              />
            </VStack>
          </Box>
        ))}
      </VStack>
      {current && (
        <ProposalDetailView
          id={current}
          actorId={actorId}
          version={version}
          onChanged={onChanged}
        />
      )}
    </HStack>
  );
}

function ProposalDetailView({ id, actorId, version, onChanged }: Props & { id: string }) {
  const { data: p, error } = useApi<ProposalDetail>(`/api/proposals/${id}`, version);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pledge, setPledge] = useState('10000');
  const [busy, setBusy] = useState(false);

  if (error) return <TextBody color="fgNegative">{error}</TextBody>;
  if (!p) return <TextBody color="fgMuted">Učitavanje…</TextBody>;

  const act = async (label: string, path: string, body: unknown = {}) => {
    setBusy(true);
    try {
      await api(`/api/proposals/${p.id}${path}`, actorId, body);
      setMessage({ ok: true, text: `${label}: uspjelo` });
      onChanged();
    } catch (e) {
      setMessage({ ok: false, text: `${label}: ${describeError(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const pledged = p.pledges.reduce((s, x) => s + x.amount, 0);
  const nextMilestone = p.milestones.find((m) => !m.releasedAt);
  const totalWeight = p.vote ? Object.values(p.vote.snapshot).reduce((a, b) => a + b, 0) : 0;
  const weightOf = (choice: string) =>
    p.vote?.ballots
      .filter((b) => b.choice === choice)
      .reduce((s, b) => s + (p.vote?.snapshot[b.actorId] ?? 0), 0) ?? 0;

  return (
    <Box background="bg" padding={3} borderRadius={400} bordered flexGrow={1} minWidth={420}>
      <VStack gap={3}>
        <VStack gap={0.5}>
          <TextTitle3 as="h2">{p.manifest.title}</TextTitle3>
          <TextCaption color="fgMuted">
            {p.id} · predlagač {p.proposerId} · {p.manifest.category}
          </TextCaption>
          <TextBody>{p.manifest.summary}</TextBody>
        </VStack>

        {message && (
          <Banner
            variant={message.ok ? 'informational' : 'error'}
            startIcon={message.ok ? 'circleCheckmark' : 'error'}
            styleVariant="inline"
            showDismiss
            onClose={() => setMessage(null)}
          >
            {message.text}
          </Banner>
        )}

        <Section title="Finansije (pravilo bruto marže 40 %)">
          <TextBody>
            Trošak {eur(p.funding.cost)} · traženo {eur(p.manifest.requestedFunding)} · marža{' '}
            {(p.funding.effectiveMargin * 100).toFixed(1)} %{' '}
            <Tag colorScheme={p.funding.meetsMarginRule ? 'green' : 'red'}>
              {p.funding.meetsMarginRule ? 'ispunjeno' : 'nije ispunjeno'}
            </Tag>
          </TextBody>
          <TextBody>
            Obećano {eur(pledged)} · zaključano u escrowu {eur(p.lockedAmount)} · isplaćeno{' '}
            {eur(p.releasedAmount)}
          </TextBody>
        </Section>

        {p.validation && (
          <Section title="Validacija paketa">
            <HStack gap={1} flexWrap="wrap">
              {p.validation.stages.map((s) => (
                <Tag
                  key={s.stage}
                  colorScheme={
                    s.status === 'pass' ? 'green' : s.status === 'warn' ? 'yellow' : 'red'
                  }
                >
                  {s.stage}: {s.status}
                </Tag>
              ))}
            </HStack>
            {p.validation.stages
              .flatMap((s) => s.findings)
              .filter((f) => f.severity !== 'info')
              .map((f) => (
                <TextCaption
                  key={f.code + f.message}
                  color={f.severity === 'error' ? 'fgNegative' : 'fgWarning'}
                >
                  {f.code}: {f.message}
                </TextCaption>
              ))}
          </Section>
        )}

        {p.vote && (
          <Section title="Glasanje dioničara">
            <TextBody>
              Za {((weightOf('yes') / totalWeight) * 100).toFixed(0)} % · protiv{' '}
              {((weightOf('no') / totalWeight) * 100).toFixed(0)} % · suzdržano{' '}
              {((weightOf('abstain') / totalWeight) * 100).toFixed(0)} % težine glasova
            </TextBody>
            <ProgressBar progress={totalWeight ? weightOf('yes') / totalWeight : 0} />
            {p.vote.result && (
              <TextCaption color="fgMuted">Rezultat: {p.vote.result.reason}</TextCaption>
            )}
            {p.status === 'voting' && (
              <HStack gap={1}>
                <Button
                  compact
                  disabled={busy}
                  onClick={() => act('Glas za', '/votes', { choice: 'yes' })}
                >
                  Glasaj za
                </Button>
                <Button
                  compact
                  variant="secondary"
                  disabled={busy}
                  onClick={() => act('Glas protiv', '/votes', { choice: 'no' })}
                >
                  Protiv
                </Button>
                <Button
                  compact
                  variant="tertiary"
                  disabled={busy}
                  onClick={() => act('Zatvaranje glasanja', '/close-vote')}
                >
                  Zatvori glasanje
                </Button>
              </HStack>
            )}
          </Section>
        )}

        {p.status === 'approved' && (
          <Section title="Ulaganje (testni iznosi, bez stvarnog novca)">
            <HStack gap={1} alignItems="flex-end">
              <Box width={200}>
                <TextInput
                  label="Iznos (€)"
                  value={pledge}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPledge(e.target.value)}
                  inputMode="decimal"
                />
              </Box>
              <Button
                compact
                disabled={busy}
                onClick={() =>
                  act('Obećanje', '/pledges', { amount: Math.round(Number(pledge) * 100) })
                }
              >
                Obećaj
              </Button>
              <Button
                compact
                variant="secondary"
                disabled={busy}
                onClick={() => act('Zaključavanje', '/lock')}
              >
                Zaključaj u escrow
              </Button>
            </HStack>
          </Section>
        )}

        {p.status === 'capital_locked' && (
          <Section title="Spremnost za izvedbu">
            <TextCaption color="fgMuted">
              Novac se ne pušta dok uprava ne potvrdi kompletan tim za izvedbu.
            </TextCaption>
            <Button
              compact
              disabled={busy}
              onClick={() => act('Potvrda spremnosti', '/confirm-readiness')}
            >
              Potvrdi spremnost
            </Button>
          </Section>
        )}

        {p.milestones.length > 0 && (
          <Section title="Faze i isplate iz escrowa">
            {p.milestones.map((m) => (
              <Box key={m.index} padding={1.5} borderRadius={300} bordered>
                <VStack gap={1}>
                  <HStack justifyContent="space-between" alignItems="center">
                    <TextLabel1>
                      {m.index + 1}. {m.title} · {eur(m.amount)}
                    </TextLabel1>
                    <Tag colorScheme={m.releasedAt ? 'green' : 'gray'}>
                      {m.releasedAt ? `isplaćeno (${m.releasedBy})` : 'čeka'}
                    </Tag>
                  </HStack>
                  <HStack gap={1} flexWrap="wrap">
                    {m.requiredAttestations.map((role) => {
                      const a = m.attestations.find((x) => x.role === role);
                      return (
                        <Tag key={role} colorScheme={a ? 'green' : 'yellow'}>
                          {role}: {a ? a.actorId : 'nedostaje'}
                        </Tag>
                      );
                    })}
                  </HStack>
                  {p.status === 'in_execution' && m === nextMilestone && (
                    <HStack gap={1} flexWrap="wrap">
                      {m.requiredAttestations
                        .filter((role) => !m.attestations.some((x) => x.role === role))
                        .map((role) => (
                          <Button
                            key={role}
                            compact
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              act('Potvrda faze', `/milestones/${m.index}/attestations`, {
                                role,
                                evidenceUri: `oip://evidence/${p.id}/m${m.index}/${role}`,
                              })
                            }
                          >
                            Potvrdi kao {role}
                          </Button>
                        ))}
                      <Button
                        compact
                        disabled={busy}
                        onClick={() => act('Isplata', `/milestones/${m.index}/release`)}
                      >
                        Isplati fazu
                      </Button>
                    </HStack>
                  )}
                </VStack>
              </Box>
            ))}
          </Section>
        )}

        {['approved', 'capital_locked', 'in_execution'].includes(p.status) && (
          <HStack gap={1}>
            <Button
              compact
              variant="tertiary"
              disabled={busy}
              onClick={() => act('Revizija', '/audit')}
            >
              Pokreni reviziju
            </Button>
            <Button
              compact
              variant="negative"
              disabled={busy}
              onClick={() =>
                act('Otkazivanje', '/cancel', { reason: 'Otkazano iz web aplikacije' })
              }
            >
              Otkaži i vrati sredstva
            </Button>
          </HStack>
        )}
      </VStack>
    </Box>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <VStack gap={1}>
      <TextHeadline as="h3">{title}</TextHeadline>
      {children}
    </VStack>
  );
}
