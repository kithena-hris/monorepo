'use client';

import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type JSX } from 'react';

import { cn } from '../../lib/cn';
import { isSpringSettled, springs, stepSpring } from '../../lib/spring';
import { usePrefersReducedMotion } from '../../lib/use-media-query';

export interface AnimatedNumberProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  value: number;
  /** How the figure is written at every step on the way: `(n) => `${Math.round(n)}%``. */
  format?: (value: number) => string;
}

const whole = (n: number): string => String(Math.round(n));

/**
 * A figure that travels to its new value when the value changes: a count on a
 * page that updates while it is open, a total as rows are ticked.
 *
 * Never on first draw. The page arrives with the figure it has, as the server
 * drew it; counting up from nothing would show a wrong number on the way to
 * the right one. What moves is a change, from the figure on screen at that
 * moment, so a second change mid-way carries on from where the first had got
 * to rather than starting over.
 *
 * The `move` spring, critically damped: a number that overshot would say
 * something untrue for a frame. Under reduced motion it changes in place. A
 * screen reader is given the true value at once and none of the steps.
 */
export function AnimatedNumber({
  value,
  format = whole,
  className,
  ...props
}: AnimatedNumberProps): JSX.Element {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  const spring = useRef({ x: value, v: 0 });
  useEffect(() => {
    const from = spring.current.x;
    if (reduced || from === value) {
      spring.current = { x: value, v: 0 };
      setShown(value);
      return undefined;
    }
    // Close enough is a share of the distance travelled: a pixel means nothing to a count.
    const near = Math.abs(value - from) / 200;
    let last: number | null = null;
    let frame = requestAnimationFrame(function tick(now) {
      // A tab left in the background comes back with seconds to catch up on.
      const dt = last === null ? 1 / 60 : Math.min((now - last) / 1000, 1 / 30);
      last = now;
      spring.current = stepSpring(spring.current, value, springs.move, dt);
      if (isSpringSettled(spring.current, value, { distance: near, velocity: near * 10 })) {
        spring.current = { x: value, v: 0 };
        setShown(value);
        return;
      }
      setShown(spring.current.x);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [value, reduced]);
  return (
    <span className={cn('tabular-nums', className)} {...props}>
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
