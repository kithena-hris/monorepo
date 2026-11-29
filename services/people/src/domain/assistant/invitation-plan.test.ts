import { describe, expect, it } from 'vitest';

import { ownRules, propose, readRules, type Hire } from './invitation-plan.js';

const TODAY = '2026-12-01';
const hire = (personId: string, startsOn: string | null, email = true, missing = 0): Hire => ({
  personId,
  startsOn,
  email,
  missing,
});
const HIRES = [
  hire('soon', '2026-12-08'),
  hire('later', '2027-01-15'),
  hire('undated', null),
  hire('no-email', '2026-12-08', false),
  hire('half-filled', '2026-12-08', true, 3),
];
const plan = (rules: Parameters<typeof propose>[1]) =>
  Object.fromEntries(propose(HIRES, rules, TODAY).map((p) => [p.personId, p]));

describe('an invitation plan', () => {
  it('sends to everyone now, but for a hire with no email, or details still missing', () => {
    const p = plan([{ who: 'everyone', when: 'now' }]);
    expect(p['soon']).toMatchObject({ send: 'now', sendOn: null, why: 'rule' });
    expect(p['undated']).toMatchObject({ send: 'now' });
    expect(p['no-email']).toMatchObject({ send: 'skip', why: 'no_email' });
    expect(p['half-filled']).toMatchObject({ send: 'skip', why: 'missing_details' });
  });

  it('keeps each for a number of days before their first day', () => {
    const p = plan([{ who: 'everyone', when: 'before_start', daysBefore: 14 }]);
    expect(p['later']).toMatchObject({ send: 'on', sendOn: '2027-01-01', why: 'rule' });
    // The day has passed already: it goes now, and says why.
    expect(p['soon']).toMatchObject({ send: 'now', sendOn: null, why: 'day_passed' });
    // No first day to count back from: left for a person to decide.
    expect(p['undated']).toMatchObject({ send: 'skip', why: 'no_start_date' });
  });

  it('reads the rules in order, the first that fits deciding', () => {
    const p = plan([
      { who: 'starting_within', withinDays: 14, when: 'now' },
      { who: 'no_start_date', when: 'skip' },
      { who: 'everyone', when: 'before_start', daysBefore: 7 },
    ]);
    expect(p['soon']).toMatchObject({ send: 'now' });
    expect(p['later']).toMatchObject({ send: 'on', sendOn: '2027-01-08' });
    expect(p['undated']).toMatchObject({ send: 'skip', why: 'rule' });
  });

  it('sends on a day, or now when that day is not ahead, and leaves who no rule fits', () => {
    expect(plan([{ who: 'everyone', when: 'on', date: '2026-12-05' }])['later']).toMatchObject({
      send: 'on',
      sendOn: '2026-12-05',
    });
    expect(plan([{ who: 'everyone', when: 'on', date: '2026-11-30' }])['later']).toMatchObject({
      send: 'now',
      why: 'day_passed',
    });
    expect(plan([{ who: 'starting_after', withinDays: 30, when: 'now' }])['soon']).toMatchObject({
      send: 'skip',
      why: 'no_rule',
    });
  });
});

describe('what a model answers', () => {
  it('is read as rules, anything that is not one dropped', () => {
    expect(
      readRules(
        JSON.stringify({
          rules: [
            { who: 'starting_within', withinDays: 14, when: 'now' },
            { who: 'managers', when: 'now' },
            { when: 'before_start', daysBefore: 7 },
          ],
        }),
      ),
    ).toEqual([
      { who: 'starting_within', withinDays: 14, when: 'now' },
      { who: 'everyone', when: 'before_start', daysBefore: 7 },
    ]);
  });

  it('is nothing when it is not rules', () => {
    expect(readRules('sure, here you go')).toBeNull();
    expect(readRules('{"rules":[]}')).toBeNull();
    expect(readRules('{"rules":[{"when":"on"}]}')).toBeNull();
  });
});

describe('People’s own reading of the sentence', () => {
  it('sends now when nothing else is said', () => {
    expect(ownRules('', TODAY)).toEqual([{ who: 'everyone', when: 'now' }]);
    expect(ownRules('send them all now', TODAY)).toEqual([{ who: 'everyone', when: 'now' }]);
  });

  it('reads days and weeks before the first day', () => {
    expect(ownRules('two weeks before they start', TODAY)).toEqual([
      { who: 'everyone', when: 'before_start', daysBefore: 14 },
    ]);
    expect(ownRules('Schedule each 3 days before their first day', TODAY)).toEqual([
      { who: 'everyone', when: 'before_start', daysBefore: 3 },
    ]);
    expect(ownRules('on their first day', TODAY)).toEqual([
      { who: 'everyone', when: 'before_start', daysBefore: 0 },
    ]);
  });

  it('reads who starts soon apart from the rest', () => {
    expect(
      ownRules('now for those starting within 2 weeks, the rest a week before they start', TODAY),
    ).toEqual([
      { who: 'starting_within', withinDays: 14, when: 'now' },
      { who: 'everyone', when: 'before_start', daysBefore: 7 },
    ]);
  });

  it('reads a day', () => {
    expect(ownRules('send on 2026-12-10', TODAY)).toEqual([
      { who: 'everyone', when: 'on', date: '2026-12-10' },
    ]);
    expect(ownRules('tomorrow', TODAY)).toEqual([
      { who: 'everyone', when: 'on', date: '2026-12-02' },
    ]);
  });
});
