/**
 * What federation exposes to the browser: the same names as `index.ts`, each
 * screen in a chunk of its own (`./split.tsx`).
 */
import './styles.css';

import { split } from './split';

export const Overview = split(() => import('./overview'), 'Overview');
export const Runs = split(() => import('./overview'), 'Runs');
export const Run = split(() => import('./run'), 'Run');
export const RunEmployee = split(() => import('./run'), 'RunEmployee');
export const Employees = split(() => import('./employees'), 'Employees');
export const Employee = split(() => import('./employees'), 'Employee');
export const Settings = split(() => import('./settings'), 'Settings');
export const Items = split(() => import('./settings'), 'Items');
