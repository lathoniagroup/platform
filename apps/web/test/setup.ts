import { vi } from 'vitest';

// jsdom has no canvas; CDS's animation dependency (lottie) draws on one when it loads.
vi.mock('lottie-web', () => ({
  default: { loadAnimation: () => ({ destroy() {}, play() {}, stop() {} }) },
}));

// Browser APIs jsdom leaves out but CDS layout code calls.
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= Observer as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= Observer as unknown as typeof IntersectionObserver;
window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }) as MediaQueryList;
