import { VStack, Box, HStack } from '@coinbase/cds-web/layout';
import { TextBody, TextCaption } from '@coinbase/cds-web/typography';
import { Tag } from '@coinbase/cds-web/tag';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@coinbase/cds-web/tables';
import { useApi } from '../useApi';
import type { LedgerEntry } from '../types';

export function LedgerPage({ version }: { version: number }) {
  const { data, error } = useApi<{ verification: { valid: boolean }; entries: LedgerEntry[] }>(
    '/api/ledger',
    version,
  );
  if (error) return <TextBody color="fgNegative">{error}</TextBody>;
  if (!data) return <TextBody color="fgMuted">Učitavanje…</TextBody>;
  const entries = [...data.entries].reverse();
  return (
    <VStack gap={2}>
      <HStack gap={1} alignItems="center">
        <Tag colorScheme={data.verification.valid ? 'green' : 'red'}>
          {data.verification.valid ? 'Lanac hash-eva ispravan' : 'Lanac hash-eva PREKINUT'}
        </Tag>
        <TextCaption color="fgMuted">
          {entries.length} zapisa, svaki vezan za prethodni SHA-256 hash-om
        </TextCaption>
      </HStack>
      <Box background="bg" borderRadius={400} bordered>
        <Table bordered variant="ruled">
          <TableHeader>
            <TableRow>
              <TableCell title="#" width="6%" />
              <TableCell title="Vrijeme" width="20%" />
              <TableCell title="Događaj" width="28%" />
              <TableCell title="Član" width="14%" />
              <TableCell title="Predmet" width="16%" />
              <TableCell title="Hash" width="16%" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.seq}>
                <TableCell title={String(e.seq)} />
                <TableCell title={new Date(e.at).toLocaleString('bs-BA')} />
                <TableCell title={e.type} />
                <TableCell title={e.actorId} />
                <TableCell title={e.subjectId ?? '—'} />
                <TableCell title={`${e.hash.slice(0, 10)}…`} />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </VStack>
  );
}
