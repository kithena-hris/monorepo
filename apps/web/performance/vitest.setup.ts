import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll } from 'vitest';
import { setLocale } from '@reach/ui';

// The fixtures are the code's own British English: dates and numbers read as an en-GB reader sees them.
setLocale(() => 'en-GB');

afterEach(() => {
  cleanup();
});

/*
 * What jsdom does not implement and Reach's primitives reach for. Stubs, not
 * behaviour: nothing here is under test, it only lets a component mount.
 * The answers describe a desk: every `min-width` query matches and nothing
 * else does, so a fine pointer. The phone is `*.phone.test.tsx`, in Chromium.
 */
Object.assign(globalThis, {
  ResizeObserver: class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  },
  // A stepped dialog watches whether its foot is in view.
  IntersectionObserver: class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  },
});
// A server-render test (`// @vitest-environment node`) has no DOM to stub.
if (typeof window !== 'undefined') {
  Object.assign(window, {
    matchMedia: (query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
  Object.assign(Element.prototype, {
    scrollIntoView: () => undefined,
    scrollTo: () => undefined,
    getAnimations: () => [],
    hasPointerCapture: () => false,
    releasePointerCapture: () => undefined,
  });

  /*
   * axe builds its rule caches on its first call, and that first call cost more
   * than a whole later test. Paid here, once per file, where it is setup rather
   * than the first test's time.
   */
  beforeAll(async () => {
    await axe.run(document.body, { rules: { region: { enabled: false } } });
  });
}
