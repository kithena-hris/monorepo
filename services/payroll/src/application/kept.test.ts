import { describe, expect, it, vi } from 'vitest';

import { kept, noting, wroteIn } from './kept.js';
import type { Tx } from './ports.js';

describe('an answer kept between reads', () => {
  it('is made once, and again once the company is written to', async () => {
    const answers = kept();
    const make = vi.fn(() => Promise.resolve('rows'));
    expect(await answers.of('t', 'december', make)).toBe('rows');
    expect(await answers.of('t', 'december', make)).toBe('rows');
    expect(make).toHaveBeenCalledTimes(1);
    answers.wrote('t');
    await answers.of('t', 'december', make);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('is one company’s: another’s write changes nothing, and neither reads the other’s', async () => {
    const answers = kept();
    expect(await answers.of('mine', 'december', () => Promise.resolve('mine'))).toBe('mine');
    expect(await answers.of('theirs', 'december', () => Promise.resolve('theirs'))).toBe('theirs');
    answers.wrote('theirs');
    const make = vi.fn(() => Promise.resolve('again'));
    expect(await answers.of('mine', 'december', make)).toBe('mine');
    expect(make).not.toHaveBeenCalled();
  });

  it('is not served again when a write landed while it was being made', async () => {
    const answers = kept();
    await answers.of('t', 'december', () => {
      answers.wrote('t');
      return Promise.resolve('before the write');
    });
    expect(await answers.of('t', 'december', () => Promise.resolve('after it'))).toBe('after it');
  });

  it('holds only as many as it has room for, dropping the one read longest ago', async () => {
    const answers = kept(2);
    const make = (value: string) => vi.fn(() => Promise.resolve(value));
    await answers.of('t', 'october', make('o'));
    await answers.of('t', 'november', make('n'));
    await answers.of('t', 'october', make('o'));
    await answers.of('t', 'december', make('d'));
    const october = make('o');
    const november = make('n');
    await answers.of('t', 'october', october);
    await answers.of('t', 'november', november);
    expect(october).not.toHaveBeenCalled();
    expect(november).toHaveBeenCalledTimes(1);
  });
});

describe('stores that say when they write', () => {
  it('take a read for a read and anything else for a write', async () => {
    const wrote = vi.fn();
    const tx = noting(
      {
        employees: {
          get: () => Promise.resolve(null),
          byAccount: () => Promise.resolve(null),
          list: () => Promise.resolve([]),
          save: () => Promise.resolve(),
        },
        frozen: { between: () => Promise.resolve([]), forPerson: () => Promise.resolve([]) },
        admins: { has: () => Promise.resolve(false), somethingNew: () => Promise.resolve('done') },
      } as unknown as Tx,
      wrote,
    );
    await tx.employees.get('a');
    await tx.employees.byAccount('a');
    await tx.employees.list();
    await tx.frozen.between('2026-01', '2026-02');
    await tx.frozen.forPerson('a');
    await tx.admins.has('a');
    expect(wrote).not.toHaveBeenCalled();
    await tx.employees.save({} as never);
    expect(wrote).toHaveBeenCalledTimes(1);
    // A method nobody listed is a write until it is named a read.
    const admins = tx.admins as unknown as { somethingNew: () => Promise<string> };
    expect(await admins.somethingNew()).toBe('done');
    expect(wrote).toHaveBeenCalledTimes(2);
  });

  it('is made once for two readers asking at the same moment', async () => {
    const answers = kept();
    const make = vi.fn(
      () =>
        new Promise<string>((done) => {
          setTimeout(() => {
            done('rows');
          }, 5);
        }),
    );
    const both = await Promise.all([
      answers.of('t', 'december', make),
      answers.of('t', 'december', make),
    ]);
    expect(both).toEqual(['rows', 'rows']);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('asks again for what could not be made', async () => {
    const answers = kept();
    await expect(
      answers.of('t', 'december', () => Promise.reject(new Error('down'))),
    ).rejects.toThrow('down');
    expect(await answers.of('t', 'december', () => Promise.resolve('rows'))).toBe('rows');
  });

  it('knows a transaction that has written, whose reads are its own', async () => {
    const stores = {
      employees: { list: () => Promise.resolve([]), save: () => Promise.resolve() },
    } as unknown as Tx;
    const tx = noting(stores, () => undefined);
    await tx.employees.list();
    expect(wroteIn(tx)).toBe(false);
    await tx.employees.save({} as never);
    expect(wroteIn(tx)).toBe(true);
  });
});
