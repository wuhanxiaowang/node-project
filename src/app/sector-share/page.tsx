import { SectorShareChart } from '@/components/SectorShareChart';

export const runtime = 'nodejs';

/** 行业主题份额看板：6 个方向各一只 ETF，数据与宽基页隔离 */
export default function SectorSharePage() {
  return <SectorShareChart />;
}
