'use client';

import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function DeleteButton({ recipeId }: { recipeId: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await fetch(`/api/recipes/${recipeId}`, { method: 'DELETE' });
      router.push('/recipes');
      router.refresh();
    } catch (err) {
      console.error('Delete failed:', err);
      setDeleting(false);
    }
  };

  if (confirming) {
    return (
      <div className="flex items-center gap-2">
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="px-4 py-2 rounded-lg bg-red-500/20 text-red-400 border border-red-500/20 hover:bg-red-500/30 transition-colors text-sm disabled:opacity-50"
        >
          {deleting ? '删除中...' : '确认删除'}
        </button>
        <button
          onClick={() => setConfirming(false)}
          className="px-4 py-2 rounded-lg bg-surface hover:bg-surface-hover border border-border transition-colors text-sm"
        >
          取消
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface hover:bg-red-500/10 border border-border hover:border-red-500/20 hover:text-red-400 transition-colors text-sm"
    >
      <Trash2 className="w-3.5 h-3.5" />
      删除
    </button>
  );
}
