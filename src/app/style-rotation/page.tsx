import { StyleRotationBoard } from '@/components/StyleRotationBoard';
import { getStyleRatioData } from '@/lib/style-ratio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 风格轮动：创业板指 ÷ 中证红利 温度计 + 2010 年以来历史回溯 */
export default async function StyleRotationPage() {
  const data = await getStyleRatioData();
  return <StyleRotationBoard initialData={data} />;
}
