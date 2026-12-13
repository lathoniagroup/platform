import { useCallback, useEffect, useState } from 'react';
import { Box, HStack, VStack } from '@coinbase/cds-web/layout';
import { TextBody, TextCaption, TextTitle2 } from '@coinbase/cds-web/typography';
import { Select, SelectOption } from '@coinbase/cds-web/controls';
import { SegmentedTabs } from '@coinbase/cds-web/tabs';
import { Banner } from '@coinbase/cds-web/banner';
import { Tag } from '@coinbase/cds-web/tag';
import { api, describeError } from './api';
import type { ActorView } from './types';
import { ReadinessPage } from './pages/ReadinessPage';
import { SiteMapPage } from './pages/SiteMapPage';
import { ProposalsPage } from './pages/ProposalsPage';
import { LedgerPage } from './pages/LedgerPage';
import { PolicyPage } from './pages/PolicyPage';

type PageId = 'readiness' | 'map' | 'proposals' | 'ledger' | 'policy';
const TABS: Array<{ id: PageId; label: string }> = [
  { id: 'readiness', label: 'Spremnost' },
  { id: 'map', label: 'Parcele' },
  { id: 'proposals', label: 'Prijedlozi' },
  { id: 'ledger', label: 'Knjiga doprinosa' },
  { id: 'policy', label: 'Pravila pristupa' },
];

export function App() {
  const [actors, setActors] = useState<ActorView[]>([]);
  const [actorId, setActorId] = useState('dario');
  const [page, setPage] = useState<PageId>('readiness');
  const [error, setError] = useState<string | null>(null);
  // Bumped after every mutation so every page refetches the shared state.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api<ActorView[]>('/api/actors')
      .then(setActors)
      .catch((e: unknown) => setError(describeError(e)));
  }, [version]);

  const me = actors.find((a) => a.id === actorId);
  const activeTab = TABS.find((t) => t.id === page) ?? null;

  return (
    <Box background="bgAlternate" minHeight="100vh">
      <VStack gap={3} padding={4} maxWidth={1200} width="100%" style={{ margin: '0 auto' }}>
        <HStack justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2}>
          <VStack gap={0.5}>
            <TextTitle2 as="h1">Open Infrastructure</TextTitle2>
            <TextCaption color="fgMuted">
              Živi centar od vrbe · prototip · testni podaci, bez stvarnog novca
            </TextCaption>
          </VStack>
          <HStack gap={2} alignItems="center">
            {me && (
              <HStack gap={1} flexWrap="wrap">
                {me.effectiveRoles.map((r) => (
                  <Tag key={r} colorScheme="blue">
                    {r}
                  </Tag>
                ))}
                {!me.identityVerified && <Tag colorScheme="red">neverifikovan</Tag>}
              </HStack>
            )}
            <Box width={260}>
              <Select
                label="Radim kao"
                value={actorId}
                valueLabel={me?.displayName ?? actorId}
                onChange={(v: string) => setActorId(v)}
              >
                {actors.map((a) => (
                  <SelectOption key={a.id} value={a.id} title={a.displayName} />
                ))}
              </Select>
            </Box>
          </HStack>
        </HStack>

        <Banner variant="warning" startIcon="info" title="Prototip" styleVariant="inline">
          Prijava je zamijenjena biranjem člana iznad. Sva pravila (RBAC, ABAC, razdvajanje
          dužnosti) provjerava server. Ulaganje u udjele ili tokene traži pravni okvir za
          vrijednosne papire, KYC i AML prije bilo kakve stvarne upotrebe.
        </Banner>

        <SegmentedTabs
          tabs={TABS}
          activeTab={activeTab}
          onChange={(t) => t && setPage(t.id)}
          accessibilityLabel="Stranice"
        />

        {error && (
          <Banner
            variant="error"
            startIcon="error"
            title="Server nije dostupan"
            styleVariant="inline"
          >
            <TextBody>{error}. Pokreni API naredbom npm run dev:api.</TextBody>
          </Banner>
        )}

        {page === 'readiness' && <ReadinessPage version={version} />}
        {page === 'map' && <SiteMapPage version={version} />}
        {page === 'proposals' && (
          <ProposalsPage actorId={actorId} version={version} onChanged={refresh} />
        )}
        {page === 'ledger' && <LedgerPage version={version} />}
        {page === 'policy' && <PolicyPage actors={actors} />}
      </VStack>
    </Box>
  );
}
