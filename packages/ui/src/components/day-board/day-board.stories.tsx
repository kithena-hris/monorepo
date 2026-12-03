import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type JSX } from 'react';

import { Avatar } from '../avatar/avatar';
import { DayBoard, type DayBoardBar } from './day-board';

const meta: Meta<typeof DayBoard> = {
  title: 'Components/DayBoard',
  component: DayBoard,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: [
          'Rows by days, endless sideways: who is away and when, a rota, anything that is a bar on somebody’s line of the calendar.',
          '',
          'Only the days and the rows on screen are drawn, so ten thousand rows cost what forty do. The box scrolls sideways and the window scrolls the rows; the days ride down under the page’s header. Hovering a bar says what it is at once. Where `onPick` is given, a free day after `today` on a row that takes it can be pressed, or a run of days dragged across.',
          '',
          'It fetches nothing: `onRange` says which days are drawn and kept ready, and the caller passes more `bars` as it reads them.',
          '',
          'Imported from its own entry, `@reach/ui/day-board`, so only the screen that draws one loads it.',
        ].join('\n'),
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof DayBoard>;

const NAMES = ['Grace Hopper', 'Alan Turing', 'Ada Lovelace', 'Edsger Dijkstra', 'Barbara Liskov'];
const rows = NAMES.map((name, n) => ({
  id: `p${String(n)}`,
  label: name,
  leading: <Avatar name={name} size="sm" aria-hidden />,
}));
const bars: DayBoardBar[] = [
  {
    id: 'a',
    row: 'p0',
    from: '2026-10-13',
    to: '2026-10-16',
    label: 'Vacation',
    tip: 'Vacation · 13–16 Oct',
    color: 'var(--color-chart-1)',
  },
  {
    id: 'b',
    row: 'p1',
    from: '2026-10-19',
    to: '2026-10-23',
    label: 'Vacation',
    tip: 'Vacation · 19–23 Oct · waiting for approval',
    color: 'var(--color-chart-1)',
    tentative: true,
  },
  {
    id: 'c',
    row: 'p2',
    from: '2026-10-21',
    to: '2026-10-21',
    label: 'Personal day',
    tip: 'Personal day · 21 Oct',
    color: 'var(--color-chart-2)',
  },
  {
    id: 'd',
    row: 'p3',
    from: '2026-10-26',
    to: '2026-11-06',
    label: 'Parental leave',
    tip: 'Parental leave · 26 Oct – 6 Nov',
    color: 'var(--color-chart-3)',
  },
];

/** A team across the months: scroll sideways for as long as there are days. */
export const Team: Story = {
  render: () => (
    <DayBoard
      label="The team, by day"
      rows={rows}
      bars={bars}
      anchor="2026-10-01"
      today="2026-10-08"
      locale="en-GB"
      countLabel="In"
      day={(date) =>
        date === '2026-10-12'
          ? { hatched: true, note: 'A public holiday' }
          : date === '2026-10-21'
            ? { clash: true, count: 3, note: '3 of 5 in' }
            : new Date(`${date}T00:00:00Z`).getUTCDay() % 6 === 0
              ? undefined
              : { count: 5 }
      }
    />
  ),
};

function Picking(): JSX.Element {
  const [picked, setPicked] = useState(
    'Press a free day after today on Grace’s row, or drag across a few.',
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-fg-muted">{picked}</p>
      <DayBoard
        label="The team, by day"
        rows={rows.map((row, n) => (n === 0 ? { ...row, highlighted: true } : row))}
        bars={bars}
        anchor="2026-10-01"
        today="2026-10-08"
        locale="en-GB"
        pickable={(row) => row === 'p0'}
        pickLabel="Request time off"
        onPick={(_row, from, to) => {
          setPicked(from === to ? `Picked ${from}.` : `Picked ${from} to ${to}.`);
        }}
      />
    </div>
  );
}

/** One row takes a press on its free days after today: the start of a request. */
export const Pickable: Story = { render: () => <Picking /> };
