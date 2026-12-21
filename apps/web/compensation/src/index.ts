/**
 * The only file federation exposes (CMP-050). Each screen is `framed`: the
 * host's trail and actions join the screen's own header (`./frame.tsx`).
 */
import './styles.css';

import { Bands as BandsScreen } from './bands';
import { Cycle as CycleScreen, Cycles as CyclesScreen, Requests as RequestsScreen } from './cycles';
import { framed } from './frame';
import { Overview as OverviewScreen } from './overview';
import { Me as MeScreen, People as PeopleScreen, Person as PersonScreen } from './people';
import { Components as ComponentsScreen, Settings as SettingsScreen } from './settings';

export const Overview = framed(OverviewScreen);
export const People = framed(PeopleScreen);
export const Person = framed(PersonScreen);
export const Me = framed(MeScreen);
export const Cycles = framed(CyclesScreen);
export const Cycle = framed(CycleScreen);
export const Requests = framed(RequestsScreen);
export const Bands = framed(BandsScreen);
export const Settings = framed(SettingsScreen);
export const Components = framed(ComponentsScreen);
