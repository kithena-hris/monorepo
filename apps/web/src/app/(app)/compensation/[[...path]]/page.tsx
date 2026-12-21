import type { JSX } from 'react';

import { flatSearch } from '../../../../components/people-area';
import { RemoteArea } from '../../../../components/remote-area';

/** Everything under `/compensation`, rendered by the Compensation remote (`RemoteArea`). */
export default async function Compensation({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const { path = [] } = await params;
  return (
    <RemoteArea
      path={['/compensation', ...path].join('/')}
      search={await flatSearch(searchParams)}
    />
  );
}
