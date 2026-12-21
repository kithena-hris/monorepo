import { capability } from './capability.js';

/**
 * Compensation's capabilities (Compensation PRD §10; assistant PRD §8.6):
 * where a review cycle stands, who needs a look and what waits for the asker,
 * read as the asker in Compensation's own access rules. Never an amount: not
 * what anybody is paid, a band's figures, a raise or a budget. The assistant
 * can say a proposal waits for approval, not what it proposes.
 */

/** The review cycles the asker has a part in: each one's state, its day and how many proposals wait. */
export const CompensationCycles = capability({
  name: 'compensation.cycles',
  version: 1,
  module: 'compensation',
  about:
    'Compensation review cycles: whether each is being set up, open to proposals, in review, approved or applied, when proposals are due and how many wait for a decision.',
  accepts: {},
  output: 'items',
});

/** Who needs a look, and why: nothing about how much anybody is paid. */
export const CompensationAttention = capability({
  name: 'compensation.attention',
  version: 1,
  module: 'compensation',
  about:
    'People whose compensation record needs a look, and why: no pay recorded, no grade, no pay band for their grade, or pay outside their band.',
  accepts: {},
  output: 'items',
});

/** What waits for the asker: proposals to write, to approve, or sent back to them. */
export const CompensationWaiting = capability({
  name: 'compensation.waiting',
  version: 1,
  module: 'compensation',
  about:
    'What waits for the asker in compensation: pay proposals to write for their team, proposals and pay change requests to approve, and proposals sent back to them.',
  accepts: {},
  output: 'items',
});

export const compensationCapabilities = [
  CompensationCycles,
  CompensationAttention,
  CompensationWaiting,
] as const;
