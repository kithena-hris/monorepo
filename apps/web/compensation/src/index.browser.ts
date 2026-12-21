/**
 * What federation exposes to the browser: the same names as `index.ts`, each
 * screen in a chunk of its own (`./split.tsx`).
 */
import './styles.css';

import { split } from './split';

export const Overview = split(() => import('./overview'), 'Overview');
export const People = split(() => import('./people'), 'People');
export const Person = split(() => import('./people'), 'Person');
export const Me = split(() => import('./people'), 'Me');
export const Cycles = split(() => import('./cycles'), 'Cycles');
export const Cycle = split(() => import('./cycles'), 'Cycle');
export const Requests = split(() => import('./cycles'), 'Requests');
export const Bands = split(() => import('./bands'), 'Bands');
export const Settings = split(() => import('./settings'), 'Settings');
export const Components = split(() => import('./settings'), 'Components');
