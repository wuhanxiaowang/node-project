import { getIndices } from '@/lib/indices';
import { FinanceBoard } from '@/components/FinanceBoard';

export const revalidate = 10;
export const maxDuration = 60;

export default async function FinancePage() {
  const indices = await getIndices();

  return <FinanceBoard initialData={{ indices, refreshedAt: Date.now() }} />;
}
