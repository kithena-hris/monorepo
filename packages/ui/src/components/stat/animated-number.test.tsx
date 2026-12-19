import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AnimatedNumber } from './animated-number';

describe('AnimatedNumber', () => {
  it('draws its value at once the first time, and never counts up from nothing', () => {
    const { container } = render(
      <AnimatedNumber value={62} format={(n) => `${String(Math.round(n))}%`} />,
    );
    expect(container.querySelector('[aria-hidden]')?.textContent).toBe('62%');
    expect(screen.getByText('62%', { selector: '.sr-only' })).toBeTruthy();
  });

  it('says the new value to a screen reader at once, whatever the eye is shown on the way', () => {
    const { container, rerender } = render(<AnimatedNumber value={10} />);
    rerender(<AnimatedNumber value={40} />);
    expect(container.querySelector('.sr-only')?.textContent).toBe('40');
    // The figure on screen starts from what was there: not the new value yet, not zero.
    expect(container.querySelector('[aria-hidden]')?.textContent).toBe('10');
  });
});
