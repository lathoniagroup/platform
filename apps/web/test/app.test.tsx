import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createDemoEnterprise } from '@oip/core';
import { buildApp } from '../../../packages/api/src/app';
import { App } from '../src/App';
import { Providers } from '../src/Providers';

// End-to-end in one process: the real UI talks to the real API (Fastify inject) and core.
beforeEach(async () => {
  const app = await buildApp({ enterprise: await createDemoEnterprise() });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const r = await app.inject({
      method: (init.method ?? 'GET') as 'GET' | 'POST',
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      ...(init.body ? { payload: init.body as string } : {}),
    });
    return new Response(r.body, {
      status: r.statusCode,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderApp = () =>
  render(
    <Providers>
      <App />
    </Providers>,
  );

describe('web app', () => {
  it('shows the enterprise state and capabilities', async () => {
    renderApp();
    expect(await screen.findByText(/Stanje preduzeća: Foundation/)).toBeTruthy();
    expect(await screen.findByText('Finansijska infrastruktura')).toBeTruthy();
  });

  it('lists proposals with validation and escrow milestones', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: 'Prijedlozi' }));
    expect(await screen.findByText('Faze i isplate iz escrowa')).toBeTruthy();
    expect(screen.getAllByText(/OIP-T01-00001/).length).toBeGreaterThan(0);
  });

  it('casts a vote through the API and shows the result', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: 'Prijedlozi' }));
    fireEvent.click(await screen.findByText(/OIP-A01-00003/));
    fireEvent.click(await screen.findByRole('button', { name: 'Glasaj za' }));
    expect(await screen.findByText('Glas za: uspjelo')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Glasaj za' }));
    expect(await screen.findByText(/Glas za: ALREADY_VOTED/)).toBeTruthy();
  });

  it('shows a policy denial from the server', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: 'Pravila pristupa' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Provjeri' }));
    await waitFor(() => expect(screen.getByText('Odbijeno')).toBeTruthy());
  });

  it('draws the parcel map', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: 'Parcele' }));
    expect(await screen.findByRole('img', { name: /Mapa parcela/ })).toBeTruthy();
    expect(await screen.findByText(/Rezervisano EXIT-N1|Parcela A-01/)).toBeTruthy();
  });
});
