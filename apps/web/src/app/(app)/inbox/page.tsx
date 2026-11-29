import type { JSX } from 'react';

import { InboxView } from '../../../components/inbox/view';

/** The Inbox (INB-030): what needs you, like work under one heading, the most pressing first. */
export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  return <InboxView view="todo" searchParams={await searchParams} />;
}
