import { getEtfShareHistory } from '@/lib/etf-share';
import { EtfShareChart } from '@/components/EtfShareChart';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function EtfSharePage() {
  const history = await getEtfShareHistory(365);
  return <EtfShareChart initialData={history} />;
}
