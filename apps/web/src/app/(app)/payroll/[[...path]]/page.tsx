import type { JSX } from 'react';

import { flatSearch } from '../../../../components/people-area';
import { RemoteArea } from '../../../../components/remote-area';

/** Everything under `/payroll`, rendered by the Payroll remote (`RemoteArea`). */
export default async function Payroll({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const { path = [] } = await params;
  return (
    <RemoteArea path={['/payroll', ...path].join('/')} search={await flatSearch(searchParams)} />
  );
}
