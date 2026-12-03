import { getIndices } from '@/lib/indices';
import { getGoldPrice } from '@/lib/gold';
import { FinanceBoard } from '@/components/FinanceBoard';

export const revalidate = 10;

export default async function FinancePage() {
  const [indices, gold] = await Promise.all([getIndices(), getGoldPrice()]);

  return (
    <FinanceBoard
      initialData={{
        indices,
        gold,
        refreshedAt: Date.now(),
      }}
    />
  );
}
