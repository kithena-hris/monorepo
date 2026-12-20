/**
 * The only file federation exposes (PAY-041). Each screen is `framed`: the
 * host's trail and actions join the screen's own header (`./frame.tsx`).
 */
import './styles.css';

import { Employee as EmployeeScreen, Employees as EmployeesScreen } from './employees';
import { framed } from './frame';
import { Overview as OverviewScreen, Runs as RunsScreen } from './overview';
import { Run as RunScreen, RunEmployee as RunEmployeeScreen } from './run';
import { Items as ItemsScreen, Settings as SettingsScreen } from './settings';

export const Overview = framed(OverviewScreen);
export const Runs = framed(RunsScreen);
export const Run = framed(RunScreen);
export const RunEmployee = framed(RunEmployeeScreen);
export const Employees = framed(EmployeesScreen);
export const Employee = framed(EmployeeScreen);
export const Settings = framed(SettingsScreen);
export const Items = framed(ItemsScreen);
