import { getEtfShareHistory } from '@/lib/etf-share';
import { EtfShareChart } from '@/components/EtfShareChart';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function EtfSharePage() {
  // 覆盖 2024-09-24 至今的沪市 ETF 历史份额
  const history = await getEtfShareHistory(1000);
  return <EtfShareChart initialData={history} />;
}
