import { StyleRotationBoard } from '@/components/StyleRotationBoard';
import { getStyleRatioData } from '@/lib/style-ratio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 快照缺失/过期时要回源东财（多轮重试），Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

/** 风格轮动：创业板指 ÷ 中证红利 温度计 + 2010 年以来历史回溯 */
export default async function StyleRotationPage() {
  const data = await getStyleRatioData();
  return <StyleRotationBoard initialData={data} />;
}
