import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  compensationEvents,
  CompensationCycleStateChanged,
  SalaryChanged,
} from './compensation.js';

function keysOf(schema: z.ZodType, out = new Set<string>()): Set<string> {
  if (schema instanceof z.ZodObject)
    for (const [key, child] of Object.entries(schema.shape)) {
      out.add(key);
      if (child instanceof z.ZodType) keysOf(child, out);
    }
  return out;
}

describe('Compensation’s events', () => {
  it('carry an amount only where Payroll pays from it', () => {
    const paying = compensationEvents
      .filter((e) => keysOf(e.payload).has('amountMinor'))
      .map((e) => e.name);
    expect(paying).toEqual(['compensation.salary.changed', 'compensation.award.granted']);
    expect([...keysOf(CompensationCycleStateChanged.payload)]).toEqual([
      'cycleId',
      'previous',
      'next',
      'people',
    ]);
  });

  it('state money in minor units, never as a decimal', () => {
    const payload = {
      personId: '018f3f6e-7c1a-7000-8000-000000000001',
      amount: { amountMinor: 6_240_000, currency: 'EUR' },
      previousAmount: null,
      basis: 'year',
      weeklyHours: '40',
      reason: 'merit',
      cycleId: null,
      supersedes: null,
    };
    expect(SalaryChanged.payload.safeParse(payload).success).toBe(true);
    expect(
      SalaryChanged.payload.safeParse({
        ...payload,
        amount: { amountMinor: 62_400.5, currency: 'EUR' },
      }).success,
    ).toBe(false);
  });
});
