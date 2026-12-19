import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDays, TrendingDown, Users, Wallet } from 'lucide-react';

import { useState, type JSX } from 'react';

import { Button } from '../button/button';
import { Sparkline } from '../chart/chart';
import { Money } from '../money/money';
import { Progress } from '../progress/progress';
import { AnimatedNumber } from './animated-number';
import { Stat } from './stat';

const meta = {
  title: 'Components/Stat',
  component: Stat,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: [
          'A single headline number, for the top of a dashboard.',
          '',
          '### Two rules that keep a dashboard honest',
          '',
          '**A delta needs a period.** `+12%` is not information; `+12% vs last quarter` is. `deltaLabel` exists to force the question, and a `delta` without one is a review comment.',
          '',
          '**Up is not good.** Headcount up is growth. Attrition up is a problem. Time-to-hire up is a problem. That is why `direction` (which way the number moved) and `sentiment` (whether that is good) are separate props: collapsing them into one is how a resignation spike gets painted green.',
          '',
          '### Sizing',
          '',
          'The tile is a container query (`@container`), not a breakpoint. The same component is dropped into a four-across desktop grid, a two-across tablet grid and a 320px sidebar, and only the tile itself knows which one it landed in, the viewport is identical in all three.',
        ].join('\n'),
      },
    },
  },
  argTypes: {
    label: {
      description:
        'What the number is. Rendered small above the value; keep it to two or three words.',
      control: 'text',
      table: { type: { summary: 'string' }, category: 'Content' },
    },
    value: {
      description:
        'The number itself. Pass a `<Money>` for currency, never a float, and never a string you formatted by hand.',
      control: 'text',
      table: { type: { summary: 'ReactNode' }, category: 'Content' },
    },
    delta: {
      description: 'The change, pre-formatted: `+12%`, `−4 days`, `+18`.',
      control: 'text',
      table: { type: { summary: 'string' }, category: 'Content' },
    },
    deltaLabel: {
      description:
        'What the delta is measured against. Required whenever `delta` is set, a change with no period is a number with no meaning.',
      control: 'text',
      table: { type: { summary: 'string' }, category: 'Content' },
    },
    direction: {
      description: 'Which way the number moved. Chooses the arrow only.',
      control: 'inline-radio',
      options: ['up', 'down', 'flat'],
      table: {
        type: { summary: "'up' | 'down' | 'flat'" },
        defaultValue: { summary: 'flat' },
        category: 'Meaning',
      },
    },
    sentiment: {
      description:
        'Whether that movement is good news. Chooses the colour. Deliberately independent of `direction`.',
      control: 'inline-radio',
      options: ['positive', 'negative', 'neutral'],
      table: {
        type: { summary: "'positive' | 'negative' | 'neutral'" },
        defaultValue: { summary: 'neutral' },
        category: 'Meaning',
      },
    },
    chart: {
      description:
        'A `Sparkline` or other small chart, beside the value, dropping under it when the tile is narrow.',
      control: false,
      table: { type: { summary: 'ReactNode' }, category: 'Content' },
    },
    icon: {
      description: 'A small glyph in the top-right. Decorative, it must not carry meaning alone.',
      control: false,
      table: { type: { summary: 'ReactNode' }, category: 'Content' },
    },
    className: {
      control: 'text',
      table: { type: { summary: 'string' }, category: 'Escape hatches' },
    },
  },
  args: {
    label: 'Headcount',
    value: '912',
    delta: '+18',
    deltaLabel: 'this quarter',
    direction: 'up',
    sentiment: 'positive',
  },
} satisfies Meta<typeof Stat>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="max-w-xs">
      <Stat {...args} />
    </div>
  ),
};

export const DirectionIsNotSentiment: Story = {
  name: 'Direction is not sentiment',
  parameters: {
    docs: {
      description: {
        story:
          'All four combinations. Read the second tile: attrition went **up**, and that is **bad**, the arrow points up and the colour is red. A component that inferred the colour from the arrow could not express this row.',
      },
    },
  },
  render: () => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-4">
      <Stat
        label="Headcount"
        value="912"
        delta="+18"
        deltaLabel="this quarter"
        direction="up"
        sentiment="positive"
        icon={<Users />}
      />
      <Stat
        label="Voluntary attrition"
        value="8.4%"
        delta="+1.2pp"
        deltaLabel="vs Q1"
        direction="up"
        sentiment="negative"
        icon={<TrendingDown />}
      />
      <Stat
        label="Time to hire"
        value="38"
        unit="days"
        delta="−6 days"
        deltaLabel="vs Q1"
        direction="down"
        sentiment="positive"
        icon={<CalendarDays />}
      />
      <Stat
        label="Offer acceptance"
        value="74%"
        delta="−9pp"
        deltaLabel="vs Q1"
        direction="down"
        sentiment="negative"
      />
    </div>
  ),
};

export const WithMoney: Story = {
  name: 'With money',
  parameters: {
    docs: {
      description: {
        story:
          'Currency goes through `<Money>`, which takes minor units as a string and formats through `Intl`. A payroll total is the last place to discover that a float lost a cent.',
      },
    },
  },
  render: () => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
      <Stat
        label="Monthly payroll"
        value={<Money minorUnits="98345000" currency="EUR" locale="en-IE" />}
        delta="+2.1%"
        deltaLabel="vs July"
        direction="up"
        sentiment="neutral"
        icon={<Wallet />}
      />
      <Stat
        label="Average base salary"
        value={<Money minorUnits="7241500" currency="EUR" locale="en-IE" />}
        delta="+€1,340"
        deltaLabel="vs Q1"
        direction="up"
        sentiment="neutral"
      />
      <Stat
        label="Unbudgeted spend"
        value={<Money minorUnits="418000" currency="EUR" locale="en-IE" />}
        delta="+€4,180"
        deltaLabel="vs plan"
        direction="up"
        sentiment="negative"
      />
    </div>
  ),
};

export const WithSparkline: Story = {
  name: 'With a sparkline',
  parameters: {
    docs: {
      description: {
        story:
          'A delta says where it moved; a sparkline says how it got there. The difference matters when a number is flat month-on-month after a spike and a recovery.',
      },
    },
  },
  render: () => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4">
      <Stat
        label="Headcount"
        value="912"
        delta="+8.3%"
        deltaLabel="vs February"
        direction="up"
        sentiment="positive"
        chart={
          <Sparkline
            label="Headcount, last 7 months"
            data={[
              { label: 'Feb', value: 842 },
              { label: 'Mar', value: 858 },
              { label: 'Apr', value: 861 },
              { label: 'May', value: 874 },
              { label: 'Jun', value: 889 },
              { label: 'Jul', value: 902 },
              { label: 'Aug', value: 912 },
            ]}
          />
        }
      />
      <Stat
        label="Absence rate"
        value="3.1%"
        delta="flat"
        deltaLabel="vs July"
        direction="flat"
        sentiment="neutral"
        chart={
          <Sparkline
            label="Absence rate, last 7 months"
            tone="warning"
            data={[
              { label: 'Feb', value: 2.8 },
              { label: 'Mar', value: 4.9 },
              { label: 'Apr', value: 5.4 },
              { label: 'May', value: 3.9 },
              { label: 'Jun', value: 3.0 },
              { label: 'Jul', value: 3.1 },
              { label: 'Aug', value: 3.1 },
            ]}
          />
        }
      />
    </div>
  ),
};

export const InANarrowColumn: Story = {
  name: 'In a narrow column',
  parameters: {
    docs: {
      description: {
        story:
          'A 220px sidebar column at a desk, the full width on a phone. The value is sized by the tile it sits in, from a container query rather than the viewport, so it steps down in the narrow column without the page having to say so.',
      },
    },
  },
  render: () => (
    <div className="flex w-55 max-w-full flex-col gap-2.5 touch:w-full">
      <Stat label="Headcount" value="312" delta="+12" direction="up" sentiment="positive" />
      <Stat
        label="Leavers"
        value="4"
        delta="−2"
        direction="down"
        sentiment="positive"
        description="Fewer leavers is down, and that is good."
      />
    </div>
  ),
};

/** Counts inside a card: on its sunken fill, without a shadow of their own. */
export const Inset: Story = {
  render: () => (
    <div className="grid max-w-xl grid-cols-4 gap-2.5 rounded-xl bg-surface p-5 shadow-sm">
      <Stat inset label="Created" value="298" />
      <Stat inset label="Updated" value="71" />
      <Stat inset label="Asked" value="14" />
      <Stat inset label="For HR" value="32" />
    </div>
  ),
};

export const FromTo: Story = {
  name: 'Before and after',
  args: { label: 'Balance', value: '13', from: '18', unit: 'days' },
  parameters: {
    docs: {
      description: {
        story:
          '`from` prints the value before a change, small, ahead of an arrow: what an action will do, previewed before it is taken. Read out as "From 18 to 13". A trend over time is `delta`, not this.',
      },
    },
  },
  render: (args) => (
    <div className="grid max-w-md grid-cols-2 gap-3">
      <Stat label={args.label} value={args.value} from={args.from} unit="days" />
      <Stat label="Hours" value="-4" from="2" unit="h" inset />
    </div>
  ),
};

/**
 * What the number is out of, full width under it: a segmented `Progress` as
 * the tile's child, spent solid and committed hatched, before the line of
 * context.
 */
export const WithMeter: Story = {
  name: 'With a meter',
  render: () => (
    <div className="grid max-w-xl grid-cols-2 gap-3">
      <Stat label="Allowance" value="11.5" unit="left" description="Up to 5 carry into next year.">
        <Progress
          label="Allowance"
          max={25}
          showValue
          valueLabel="25 a year"
          segments={[
            { value: 10.5, label: '10.5 used' },
            { value: 3, label: '3 committed', pattern: 'hatched' },
          ]}
        />
      </Stat>
      <Stat label="Second allowance" value="2" unit="left">
        <Progress
          label="Second allowance"
          max={3}
          showValue
          valueLabel="3 a year"
          segments={[{ value: 1, label: '1 used', tone: 'chart-2' }]}
        />
      </Stat>
    </div>
  ),
};

export const IconBesideTheLabel: Story = {
  name: 'Icon beside the label',
  parameters: {
    docs: {
      description: {
        story:
          '`iconPosition="start"` sets the icon before the label, as its marker, for a row of tiles told apart by kind; the default keeps it at the far side. With a `tone` the start icon sits in a tinted tile, as a widget’s does.',
      },
    },
  },
  render: () => (
    <div className="grid max-w-2xl grid-cols-2 gap-3">
      <Stat iconPosition="start" icon={<Users />} label="Self reviews" value="12" unit="of 40 in" />
      <Stat icon={<Users />} label="Self reviews" value="12" unit="of 40 in" />
      <Stat
        iconPosition="start"
        tone="chart-2"
        icon={<Users />}
        label="Self reviews"
        value="12"
        unit="of 40 in"
      />
    </div>
  ),
};

export const OpensWhatItCounts: Story = {
  name: 'Opens what it counts',
  parameters: {
    docs: {
      description: {
        story:
          'A figure is the first question, never the last. `href` makes the tile open the list it counts, already filtered, and its label names the link; `action` puts a control at its top end, above that link.',
      },
    },
  },
  render: () => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),13rem))] gap-4">
      <Stat label="Open jobs" value="12" icon={<Users />} href="#open-jobs" />
      <Stat
        label="Offers out"
        value="4"
        description="2 waiting over a week"
        href="#offers"
        icon={<Wallet />}
      />
      <Stat label="Time to hire" value="38" unit="days" href="#time-to-hire" />
    </div>
  ),
};

function LiveCount(): JSX.Element {
  const [submitted, setSubmitted] = useState(62);
  return (
    <div className="flex max-w-xs flex-col items-start gap-3">
      <Stat
        label="Submitted"
        value={<AnimatedNumber value={submitted} format={(n) => `${String(Math.round(n))}%`} />}
        description="Of every review in the cycle"
      />
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          setSubmitted((n) => (n >= 95 ? 40 : n + 11));
        }}
      >
        Another review comes in
      </Button>
    </div>
  );
}

/**
 * A figure on a page that updates while it is open travels to its new value
 * (`AnimatedNumber`), from wherever it has got to. It is drawn as it is the
 * first time: nothing counts up from zero.
 */
export const LiveFigure: Story = {
  args: { label: 'Submitted', value: '62%' },
  render: () => <LiveCount />,
};
