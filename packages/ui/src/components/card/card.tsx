import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef, JSX, ReactNode } from 'react';

import { cn } from '../../lib/cn';

const card = cva('rounded-lg bg-surface text-fg touch:rounded-[1.375rem]', {
  variants: {
    variant: {
      /**
       * Default. The surface on the grey canvas with a hairline shadow — in
       * the dark theme, a hairline ring. The calm option in a dense screen.
       */
      raised: 'shadow-sm',
      /** A line and no fill, for grouping on a surface that is already white. */
      outline: 'bg-transparent shadow-[inset_0_0_0_1px_var(--reach-color-border-strong)]',
      /**
       * The name this system used before `raised`. It was the default and
       * callers still pass it, so it keeps the default's look.
       */
      outlined: 'shadow-sm',
      /** A grey fill and no edge. For a panel inside a panel, where another edge adds noise. */
      fill: 'bg-surface-sunken',
      /** The earlier name for `fill`. */
      sunken: 'bg-surface-sunken',
      /**
       * No fill and no edge: part of the page it sits on until pointed at.
       * With `interactive`, a wash and a ring say it can be pressed rather
       * than a lift, for a preview whose every part opens its own editor.
       */
      bare: 'bg-transparent',
      /** Lifted off the canvas. Reserve for content that floats over context. */
      elevated: 'bg-surface-raised shadow-lg',
      /**
       * Content the assistant wrote or built: a 1.5px edge that fades from
       * the accent, so a reader can tell at a glance what a machine proposed
       * from what a person entered. The edge is a gradient painted behind a
       * transparent border, which forced colours turn into a plain line.
       * `AssistantCard` puts the assistant's mark and a title on it.
       */
      assistant: [
        'border-[1.5px] border-transparent',
        '[background:linear-gradient(var(--color-surface),var(--color-surface))_padding-box,linear-gradient(135deg,var(--color-accent),color-mix(in_oklch,var(--color-accent)_20%,transparent))_border-box]',
      ],
    },
    padded: { true: 'p-5 touch:p-4', false: '' },
    /**
     * `attention`: this card holds something that is wanted and missing. Its
     * one-pixel edge takes the warning border colour, which is the reminder;
     * the card's own words (usually a `Badge tone="attention"`) are the
     * signal, because an edge is colour and colour alone says nothing to a
     * screen reader or to one reader in twelve. Deliberately not a thick
     * stripe down one side: that is the stock callout, and it shouts where
     * this only has to be findable.
     */
    tone: {
      default: '',
      // A ring rather than a border: the Reach 2 card has no border for it
      // to recolour, so the edge is drawn the way `outline` draws its own.
      attention: 'shadow-[inset_0_0_0_1px_var(--reach-color-warning-border)]',
    },
    /**
     * Something is being worked out over what the card holds, and the card
     * itself is not waiting on it: a wash of the accent crosses it, end to
     * end, for as long as the work runs, and its edge takes the accent. For
     * work in the background of a list or a table that stays usable; a card
     * with nothing to show yet wants a `Skeleton` instead. The wash is
     * decoration, so say what is happening in words somewhere too. Under
     * reduced motion the edge alone says it. Sets `aria-busy`.
     */
    working: {
      true: [
        'relative shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--color-accent)_45%,transparent)]',
        'after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit]',
        'after:bg-[linear-gradient(100deg,transparent_30%,color-mix(in_oklch,var(--color-accent)_12%,transparent)_50%,transparent_70%)]',
        'after:bg-[length:200%_100%] after:animate-shimmer motion-reduce:after:hidden',
      ],
      false: '',
    },
    /**
     * The whole card is a target. Only set this when the card really is a
     * button or a link. `asChild` it onto an `<a>`, or put a stretched link
     * inside. A div that lifts on hover and does nothing is a lie.
     */
    interactive: {
      true: [
        'cursor-pointer',
        'transition-[box-shadow,transform] duration-(--animate-duration-fast) ease-standard',
        'hover:shadow-md',
        'active:scale-[0.995]',
        'focus-within:shadow-md',
        // The lift is decoration; under reduced motion the border and shadow
        // still change, so the affordance survives without the movement.
        'motion-reduce:active:scale-100',
      ],
      false: '',
    },
  },
  compoundVariants: [
    {
      variant: 'bare',
      interactive: true,
      className: [
        'hover:bg-surface-sunken/70 hover:shadow-[inset_0_0_0_1px_var(--reach-color-border-strong)]',
        'focus-within:bg-surface-sunken/70 focus-within:shadow-[inset_0_0_0_2px_var(--reach-color-accent)]',
        'transition-[background-color,box-shadow]',
      ],
    },
  ],
  defaultVariants: {
    variant: 'raised',
    padded: false,
    interactive: false,
    tone: 'default',
    working: false,
  },
});

export interface CardProps extends ComponentPropsWithoutRef<'div'>, VariantProps<typeof card> {}

export function Card({
  className,
  variant,
  padded,
  interactive,
  tone,
  working,
  ...props
}: CardProps): JSX.Element {
  // A white card is a surface: a `List` inside it is its body, not a card of its own.
  const surface = variant !== 'fill' && variant !== 'sunken' && variant !== 'bare';
  return (
    <div
      className={cn(card({ variant, padded, interactive, tone, working }), className)}
      {...(surface ? { 'data-surface': '' } : {})}
      {...(working === true ? { 'aria-busy': true } : {})}
      {...props}
    />
  );
}

export interface ActionCardProps {
  /** A glyph for what the card starts, in a tinted tile. */
  readonly icon: ReactNode;
  readonly title: ReactNode;
  /** One line on what it does. */
  readonly description?: ReactNode;
  /** The tile's tint: `accent` for the one the page is for. */
  readonly tone?: 'neutral' | 'accent';
  /** Somewhere to go: the card is a link. Without it, a button that calls `onClick`. */
  readonly href?: string;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * A card that is one thing to start: a glyph, what it is called and a line
 * on what it does, the whole of it the target. For a short row of ways to
 * begin at the head of a page ("Add a document", "Draft one"), where a row of
 * buttons would say what but never why. A link when it has somewhere to go,
 * a button when it opens something here.
 */
export function ActionCard({
  icon,
  title,
  description,
  tone = 'neutral',
  href,
  onClick,
  disabled = false,
  className,
}: ActionCardProps): JSX.Element {
  const looks = cn(
    card({ variant: 'raised', padded: false, interactive: !disabled }),
    'flex w-full items-start gap-3 p-4 text-start',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus',
    disabled && 'cursor-not-allowed opacity-60',
    className,
  );
  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-md [&_svg]:size-5',
          tone === 'accent' ? 'bg-accent-subtle text-accent-fg' : 'bg-surface-sunken text-fg-muted',
        )}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-semibold text-fg">{title}</span>
        {description === undefined ? null : (
          <span className="text-sm text-fg-muted">{description}</span>
        )}
      </span>
    </>
  );
  if (href !== undefined && !disabled) {
    return (
      <a href={href} className={looks} {...(onClick === undefined ? {} : { onClick })}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" className={looks} disabled={disabled} onClick={onClick}>
      {body}
    </button>
  );
}

export function CardHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>): JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-x-4 px-5 pt-5 pb-4 touch:px-4 touch:pt-4 touch:pb-3',
        // A description sits under the title on a line of its own, never beside
        // it: beside, a long one pushed the title onto two lines. An action stays
        // on the title's line.
        '[&>[data-slot=card-description]]:order-last [&>[data-slot=card-description]]:basis-full',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The card's heading. An `h3` by default; `level` sets it to fit the page's
 * outline, since a card directly under a page title is a second-level heading
 * and a skipped level is a broken outline to a screen reader.
 */
export function CardTitle({
  className,
  level = 3,
  ...props
}: ComponentPropsWithoutRef<'h3'> & { readonly level?: 2 | 3 | 4 }): JSX.Element {
  const Heading = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <Heading
      className={cn('text-md leading-tight font-semibold tracking-tight text-fg', className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<'p'>): JSX.Element {
  return (
    <p
      data-slot="card-description"
      className={cn('mt-1 text-sm text-fg-muted', className)}
      {...props}
    />
  );
}

/**
 * The card's body. Under a `CardHeader` the header's own bottom padding is the
 * gap; as the card's first child it takes the same top padding a header
 * would, so a card without a title never puts its first field against its
 * edge.
 */
/**
 * The controls of what the card holds, as its head: a search, filters and
 * the view's actions over a table or a list, with a rule under them. The
 * card is then one surface, the controls and what they act on. On a card
 * whose table pins its header, give the card `overflow-clip` rather than
 * `overflow-hidden`, which would become what the header sticks to.
 */
export function CardToolbar({ className, ...props }: ComponentPropsWithoutRef<'div'>): JSX.Element {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-3 border-b border-border px-4 py-3 touch:px-3.5',
        className,
      )}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: ComponentPropsWithoutRef<'div'>): JSX.Element {
  return (
    <div
      className={cn('px-5 pb-5 first:pt-5 touch:px-4 touch:pb-4 touch:first:pt-4', className)}
      {...props}
    />
  );
}

export function CardFooter({ className, ...props }: ComponentPropsWithoutRef<'div'>): JSX.Element {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 border-t border-border px-5 py-3.5',
        'rounded-b-[inherit] touch:px-4 touch:py-3',
        className,
      )}
      {...props}
    />
  );
}
