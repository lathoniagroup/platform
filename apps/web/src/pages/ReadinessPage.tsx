import { Box, Grid, HStack, VStack } from '@coinbase/cds-web/layout';
import { TextBody, TextCaption, TextHeadline, TextTitle3 } from '@coinbase/cds-web/typography';
import { Tag } from '@coinbase/cds-web/tag';
import { ProgressBar } from '@coinbase/cds-web/visualizations';
import { useApi } from '../useApi';
import type { Readiness } from '../types';

const STATES = [
  'Genesis',
  'Foundation',
  'Infrastructure',
  'Assurance',
  'Operational',
  'Commercial',
  'Expansion',
];

const LABELS: Record<string, string> = {
  legal_structure: 'Pravna struktura',
  accounting: 'Računovodstvo',
  financial_infrastructure: 'Finansijska infrastruktura',
  operations_management: 'Operativno upravljanje',
  electrical: 'Elektro',
  plumbing: 'Vodovod',
  network: 'Mreža',
  vegetation: 'Vegetacija (vrba)',
  fire_safety: 'Zaštita od požara',
  cybersecurity: 'Kibernetička sigurnost',
  surveillance_4k: 'Video nadzor 4K',
  robotics: 'Robotika (portal za orezivanje)',
  commercial_sales: 'Komercijalna prodaja',
  expansion_readiness: 'Spremnost za širenje',
};

export function ReadinessPage({ version }: { version: number }) {
  const { data, error } = useApi<Readiness>('/api/readiness', version);
  if (error) return <TextBody color="fgNegative">{error}</TextBody>;
  if (!data) return <TextBody color="fgMuted">Učitavanje…</TextBody>;
  const idx = STATES.indexOf(data.state);
  const caps = Object.values(data.capabilities);
  return (
    <VStack gap={3}>
      <Box background="bg" padding={3} borderRadius={400} bordered>
        <VStack gap={2}>
          <HStack justifyContent="space-between" alignItems="center">
            <TextTitle3 as="h2">Stanje preduzeća: {data.state}</TextTitle3>
            <TextCaption color="fgMuted">
              {idx + 1} / {STATES.length}
            </TextCaption>
          </HStack>
          <ProgressBar progress={(idx + 1) / STATES.length} />
          <HStack gap={1} flexWrap="wrap">
            {STATES.map((s, i) => (
              <Tag
                key={s}
                colorScheme={i <= idx ? 'green' : 'gray'}
                emphasis={s === data.state ? 'high' : 'low'}
              >
                {s}
              </Tag>
            ))}
          </HStack>
          {data.nextState && (
            <TextBody color="fgMuted">
              Za {data.nextState.state} nedostaje:{' '}
              {data.nextState.missing.map((m) => LABELS[m] ?? m).join(', ')}
            </TextBody>
          )}
        </VStack>
      </Box>
      <Grid columns={3} gap={2}>
        {caps.map((c) => (
          <Box key={c.id} background="bg" padding={2} borderRadius={400} bordered>
            <VStack gap={1}>
              <HStack justifyContent="space-between" alignItems="center" gap={1}>
                <TextHeadline as="h3">{LABELS[c.id] ?? c.id}</TextHeadline>
                <Tag colorScheme={c.unlocked ? 'green' : 'yellow'}>
                  {c.unlocked ? 'otključano' : 'zaključano'}
                </Tag>
              </HStack>
              {!c.unlocked && (
                <TextCaption color="fgMuted">Treba: {c.missing.join(', ')}</TextCaption>
              )}
            </VStack>
          </Box>
        ))}
      </Grid>
    </VStack>
  );
}
