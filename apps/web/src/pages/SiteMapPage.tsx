import { useState } from 'react';
import { Box, HStack, VStack } from '@coinbase/cds-web/layout';
import { TextBody, TextCaption, TextHeadline } from '@coinbase/cds-web/typography';
import { Tag } from '@coinbase/cds-web/tag';
import { useApi } from '../useApi';
import type { Parcel, Site } from '../types';

const ZONE_FILL: Record<string, string> = {
  commercial: '#dbe7ff',
  recreation: '#d9f2e3',
  green: '#c3e8c9',
  technical: '#ede7f6',
  circulation: '#f2f2f2',
};
const SCALE = 6;

interface Rules {
  maxHeightM: number;
  worstAllowedFireClass: string;
  allowedCategories: string[];
  electricalCapacityKw: number;
  floorLoadCapacityKnPerM2: number;
  reserved: Parcel['reserved'];
}

export function SiteMapPage({ version }: { version: number }) {
  const { data: site, error } = useApi<Site>('/api/site', version);
  const [selected, setSelected] = useState<string>('A-01');
  const { data: rules } = useApi<Rules>(`/api/parcels/${selected}`, version);
  if (error) return <TextBody color="fgNegative">{error}</TextBody>;
  if (!site) return <TextBody color="fgMuted">Učitavanje…</TextBody>;
  const W = site.widthM * SCALE;
  const H = site.depthM * SCALE;
  // Site y grows northwards; SVG y grows downwards.
  const flip = (y: number, d: number) => H - (y + d) * SCALE;
  return (
    <HStack gap={3} alignItems="flex-start" flexWrap="wrap">
      <Box background="bg" padding={2} borderRadius={400} bordered>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Mapa parcela ${site.name}`}
          style={{ maxWidth: '100%', height: 'auto' }}
        >
          <rect x={0} y={0} width={W} height={H} fill="#7cb342" />
          <rect
            x={site.railCorridorM * SCALE}
            y={site.railCorridorM * SCALE}
            width={W - 2 * site.railCorridorM * SCALE}
            height={H - 2 * site.railCorridorM * SCALE}
            fill="#fafafa"
          />
          {site.parcels.map((p) => (
            <g key={p.id} onClick={() => setSelected(p.id)} style={{ cursor: 'pointer' }}>
              <rect
                x={p.bounds.x * SCALE}
                y={flip(p.bounds.y, p.bounds.depth)}
                width={p.bounds.width * SCALE}
                height={p.bounds.depth * SCALE}
                fill={ZONE_FILL[p.zone] ?? '#eee'}
                stroke={p.id === selected ? '#0052ff' : '#8a8a8a'}
                strokeWidth={p.id === selected ? 3 : 1}
                opacity={p.status === 'available' ? 1 : 0.55}
              />
              {p.reserved.map((r) => (
                <rect
                  key={r.id}
                  x={r.rect.x * SCALE}
                  y={flip(r.rect.y, r.rect.depth)}
                  width={r.rect.width * SCALE}
                  height={r.rect.depth * SCALE}
                  fill="url(#hatch)"
                  stroke="#cf202f"
                  strokeDasharray="4 3"
                />
              ))}
              <text
                x={(p.bounds.x + p.bounds.width / 2) * SCALE}
                y={flip(p.bounds.y, p.bounds.depth) + (p.bounds.depth * SCALE) / 2}
                textAnchor="middle"
                fontSize={14}
                fontWeight={600}
              >
                {p.id}
              </text>
            </g>
          ))}
          <defs>
            <pattern
              id="hatch"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#cf202f" strokeWidth="2" opacity="0.4" />
            </pattern>
          </defs>
        </svg>
        <TextCaption color="fgMuted">
          Zelen rub: živa vrba i šinski koridor portala ({site.railCorridorM} m). Crveno šrafirano:
          rezervisane zone (izlazi, depo portala, teniski teren).
        </TextCaption>
      </Box>
      <Box background="bg" padding={3} borderRadius={400} bordered width={360}>
        {rules ? (
          <VStack gap={1.5}>
            <TextHeadline as="h2">Parcela {selected}</TextHeadline>
            <TextBody>Maks. visina: {rules.maxHeightM} m</TextBody>
            <TextBody>Najlošija dozvoljena klasa gorivosti: {rules.worstAllowedFireClass}</TextBody>
            <TextBody>Struja: {rules.electricalCapacityKw} kW</TextBody>
            <TextBody>Nosivost poda: {rules.floorLoadCapacityKnPerM2} kN/m²</TextBody>
            <HStack gap={1} flexWrap="wrap">
              {rules.allowedCategories.map((c) => (
                <Tag key={c} colorScheme="blue">
                  {c}
                </Tag>
              ))}
            </HStack>
            {rules.reserved.map((r) => (
              <TextCaption key={r.id} color="fgNegative">
                Rezervisano {r.id}: {r.reason}
              </TextCaption>
            ))}
          </VStack>
        ) : (
          <TextBody color="fgMuted">Odaberi parcelu.</TextBody>
        )}
      </Box>
    </HStack>
  );
}
