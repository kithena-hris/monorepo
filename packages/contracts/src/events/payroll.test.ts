import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { PayrollMonth, payrollEvents } from './payroll.js';

/** Payroll's events name a month by id, never by what anybody is paid (PRD §6). */
function keysOf(schema: z.ZodType, out = new Set<string>()): Set<string> {
  if (schema instanceof z.ZodObject)
    for (const [key, child] of Object.entries(schema.shape)) {
      out.add(key);
      if (child instanceof z.ZodType) keysOf(child, out);
    }
  return out;
}

describe('no Payroll payload carries pay, a person or an account', () => {
  it.each(
    payrollEvents
      .filter((e) => !e.name.endsWith('activity.recorded'))
      .map((e) => [e.name, e] as const),
  )('%s', (_name, event) => {
    const keys = [...keysOf(event.payload)];
    expect(
      keys.filter((k) => /amount|salary|gross|total|iban|name|email|person/iu.test(k)),
    ).toEqual([]);
  });

  it('reads a month as a year and a month', () => {
    expect(PayrollMonth.safeParse('2026-12').success).toBe(true);
    expect(PayrollMonth.safeParse('2026-13').success).toBe(false);
    expect(PayrollMonth.safeParse('2026-1').success).toBe(false);
  });
});
