import { err, ok, type Result } from '@kithena/domain-kit';

import {
  catalogue,
  ITEM_KEY,
  itemOf,
  STARTER_ITEMS,
  SYSTEM_ITEMS,
  type ItemCategory,
  type PayItem,
} from '../domain/items.js';
import type { ItemKind } from '../domain/pay.js';
import {
  adminOnly,
  invalid,
  itemsOf,
  notFound,
  staff,
  type Ctx,
  type Settings,
} from './context.js';
import { t } from './reader-words.js';

/** How the company runs payroll, and its pay items (PRD §4, §5; PAY-023). */

/** S1: the rules a month is computed by, and who prepares and approves it. */
export async function settingsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const employees = await ctx.tx.employees.list();
  return ok({
    settings: ctx.settings,
    people: employees
      .filter((e) => e.accountId !== null)
      .map((e) => ({ personId: e.personId, name: e.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    fromPeople: employees.some((e) => e.source === 'people'),
    keepsBank: ctx.deps.keepsBank,
    canEdit: ctx.actor.admin,
  });
}

export async function saveSettings(ctx: Ctx, next: Settings): Promise<Result<unknown>> {
  const may = adminOnly(ctx);
  if (!may.ok) return may;
  if (!(Number(next.overtimeMultiplier) >= 1 && Number(next.overtimeMultiplier) <= 5))
    return err(
      invalid('Overtime is paid at between 1 and 5 times the hourly rate', ['overtimeMultiplier']),
    );
  const known = new Set((await ctx.tx.employees.list()).map((e) => e.personId));
  const named = (ids: readonly string[]) => [...new Set(ids)].filter((id) => known.has(id));
  await ctx.tx.settings.set('settings', {
    ...next,
    preparers: named(next.preparers),
    approvers: named(next.approvers),
  });
  return ok({ ok: true });
}

/** S2: the pay items. */
export async function itemsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const items = await itemsOf(ctx.tx);
  const used = new Set(
    (await ctx.tx.employees.list()).flatMap((e) => e.recurring.map((r) => r.itemKey)),
  );
  return ok({
    items: items.map((i) => ({
      ...i,
      name: i.system === true ? t(`items.${i.key}`, i.name) : i.name,
      system: i.system === true,
      recurring: used.has(i.key),
    })),
    canEdit: ctx.actor.admin,
  });
}

export interface ItemInput {
  /** Null to add one. */
  readonly key: string | null;
  readonly name: string;
  readonly kind: ItemKind;
  readonly category: ItemCategory;
  readonly code: string | null;
  readonly active: boolean;
}

const slug = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^a-z0-9]+/gu, '_')
    .replaceAll(/^_+|_+$/gu, '')
    .replace(/^(\d)/u, 'i_$1')
    .slice(0, 36) || 'item';

/** Add a pay item or change one. A built-in item takes only the provider's code. */
export async function saveItem(ctx: Ctx, input: ItemInput): Promise<Result<unknown>> {
  const may = adminOnly(ctx);
  if (!may.ok) return may;
  const kept = ((await ctx.tx.settings.get('items')) as PayItem[] | null) ?? [...STARTER_ITEMS];
  const all = catalogue(kept);
  const code = input.code === null || input.code.trim() === '' ? null : input.code.trim();
  if (input.key !== null && SYSTEM_ITEMS.some((s) => s.key === input.key)) {
    const system = itemOf(all, input.key) as PayItem;
    await ctx.tx.settings.set('items', [
      ...kept.filter((i) => i.key !== input.key),
      { ...system, code, system: undefined },
    ]);
    return ok({ key: input.key });
  }
  if (input.key !== null && !kept.some((i) => i.key === input.key))
    return err(notFound('pay item'));
  if (all.some((i) => i.key !== input.key && i.name.toLowerCase() === input.name.toLowerCase()))
    return err(invalid('There is already a pay item with that name', ['name']));
  let key = input.key ?? slug(input.name);
  for (let n = 2; input.key === null && all.some((i) => i.key === key); n += 1)
    key = `${slug(input.name).slice(0, 32)}_${String(n)}`;
  if (!ITEM_KEY.test(key)) return err(invalid('Give the item a name', ['name']));
  const held = kept.find((i) => i.key === key);
  const item: PayItem = {
    key,
    name: input.name,
    // What an item is cannot change once lines carry it: an earning stays an earning.
    kind: held?.kind ?? input.kind,
    category: input.category,
    code,
    active: input.active,
  };
  await ctx.tx.settings.set(
    'items',
    held === undefined ? [...kept, item] : kept.map((i) => (i.key === key ? item : i)),
  );
  return ok({ key });
}
