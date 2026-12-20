'use client';

import type { JSX, ReactNode } from 'react';

import { icons } from '../../icons/index';
import { cn } from '../../lib/cn';
import { t } from '../../lib/i18n';
import { Button } from '../button/button';
import { Popover, PopoverContent, PopoverTrigger } from '../popover/popover';

/**
 * How a list is laid out, in one menu at the end of its toolbar: the order,
 * the grouping, the columns.
 *
 * A list's toolbar reads the same on every screen: search, the filters in
 * force as chips with "Add filter" after them, and this. What narrows the
 * list (a filter) stays in the row, where it can be seen and removed; how the
 * list is arranged does not change which rows there are, so it folds away
 * here instead of standing in the row as a `Select` each.
 *
 * Each choice is a `ViewMenuSection`: a label and the one control under it.
 * Under a finger the menu is a sheet, as every `Popover` is.
 */
export interface ViewMenuProps {
  /**
   * What the button says. "View" in the reader's language unless the screen
   * says what is in force: "View · by manager".
   */
  label?: ReactNode;
  /** `ViewMenuSection`s, top to bottom: order, grouping, columns. */
  children: ReactNode;
  /** On the panel. */
  className?: string;
}

export function ViewMenu({ label, children, className }: ViewMenuProps): JSX.Element {
  const view = t('components.view-menu.view', 'View');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" startIcon={<icons.adjust aria-hidden />}>
          {label ?? view}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={view}
        className={cn('flex w-75 max-w-[calc(100vw-2rem)] flex-col gap-3', className)}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

export interface ViewMenuSectionProps {
  /** What the control under it chooses: "Group by". Name the control the same. */
  label: ReactNode;
  children: ReactNode;
  className?: string;
}

/** One choice in a `ViewMenu`: its label, and the control. */
export function ViewMenuSection({ label, children, className }: ViewMenuSectionProps): JSX.Element {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <p className="text-xs font-semibold text-fg-subtle">{label}</p>
      {children}
    </div>
  );
}
