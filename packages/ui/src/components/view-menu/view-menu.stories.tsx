import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus } from 'lucide-react';
import { useState, type JSX } from 'react';

import { Chip, ChipRow } from '../chip/chip';
import { Input } from '../input/input';
import { Toolbar } from '../page-layout/page-layout';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select/select';
import { ViewMenu, ViewMenuSection } from './view-menu';

const meta = {
  title: 'Components/View menu',
  component: ViewMenu,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: [
          'How a list is laid out, in one menu at the end of its toolbar: the order, the grouping, the columns.',
          '',
          '### One toolbar, on every list',
          '',
          '| Place | Holds | Why there |',
          '| --- | --- | --- |',
          '| Start | Search | The first thing typed. |',
          '| Middle | The filters in force as chips, then **Add filter** | A filter changes which rows there are, so it stays where it can be seen and removed. |',
          '| End | `ViewMenu` | Order, grouping and columns change how the rows are arranged, never which rows, so they fold away. |',
          '',
          'Do not stand a `Select` in the toolbar for a filter or for the grouping. A filter is a chip; the grouping is a section here.',
          '',
          'Each choice is a `ViewMenuSection`: a label, and the one control under it, named the same for a screen reader. Under a finger the menu opens as a sheet, as every `Popover` does.',
        ].join('\n'),
      },
    },
  },
  argTypes: {
    label: {
      description:
        'What the button says. "View" unless the screen says what is in force: "View · by manager".',
      control: 'text',
      table: { type: { summary: 'ReactNode' }, defaultValue: { summary: 'View' } },
    },
    children: { control: false, table: { type: { summary: 'ReactNode' } } },
    className: { control: false },
  },
} satisfies Meta<typeof ViewMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

function Grouping({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <ViewMenuSection label="Group by">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Group by" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No grouping</SelectItem>
          <SelectItem value="department">Department</SelectItem>
          <SelectItem value="manager">Manager</SelectItem>
        </SelectContent>
      </Select>
    </ViewMenuSection>
  );
}

export const Playground: Story = {
  args: { children: null },
  render: function Render(args) {
    const [group, setGroup] = useState('none');
    return (
      <div className="flex justify-end">
        <ViewMenu {...args}>
          <Grouping value={group} onChange={setGroup} />
        </ViewMenu>
      </div>
    );
  },
};

export const InAToolbar: Story = {
  name: 'In a toolbar',
  args: { children: null },
  parameters: {
    docs: {
      description: {
        story:
          'The whole row: search, the filters in force with Add filter, and the View menu at the end, saying what the list is grouped by.',
      },
    },
  },
  render: function Render() {
    const [group, setGroup] = useState('manager');
    const [sort, setSort] = useState('name');
    return (
      <Toolbar
        search={<Input aria-label="Search people" placeholder="Search people" />}
        filters={
          <ChipRow role="group" aria-label="Filters in force">
            <Chip field="Department" onRemove={() => undefined} removeLabel="Remove Department">
              Engineering
            </Chip>
            <Chip variant="dashed" startIcon={<Plus aria-hidden />} onClick={() => undefined}>
              Add filter
            </Chip>
          </ChipRow>
        }
        actions={
          <ViewMenu label={group === 'none' ? undefined : `View · by ${group}`}>
            <ViewMenuSection label="Sort by">
              <Select value={sort} onValueChange={setSort}>
                <SelectTrigger aria-label="Sort by" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="start">Start date</SelectItem>
                </SelectContent>
              </Select>
            </ViewMenuSection>
            <Grouping value={group} onChange={setGroup} />
          </ViewMenu>
        }
      />
    );
  },
};
