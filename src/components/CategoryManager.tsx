'use client';

import { Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface Category {
  id: number;
  name: string;
  sortOrder: number;
}

interface Props {
  onClose: () => void;
  /** 分类发生新增/重命名/删除后通知父页面刷新筛选项 */
  onChanged: () => void;
}

export default function CategoryManager({ onClose, onChanged }: Props) {
  const [list, setList] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | 'new' | null>(null);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/categories', { cache: 'no-store' });
      const data = await res.json();
      setList(Array.isArray(data) ? data : []);
    } catch {
      setError('加载分类失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async () => {
    const name = newName.trim();
    if (!name) {
      setError('请输入分类名称');
      return;
    }
    setBusyId('new');
    setError('');
    try {
      const nextOrder = list.reduce((max, c) => Math.max(max, c.sortOrder ?? 0), 0) + 1;
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, sortOrder: nextOrder }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || '新增分类失败');
        return;
      }
      setNewName('');
      await load();
      onChanged();
    } catch {
      setError('网络错误，请重试');
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (c: Category) => {
    setEditingId(c.id);
    setEditName(c.name);
    setConfirmId(null);
    setError('');
  };

  const handleRename = async (c: Category) => {
    const name = editName.trim();
    if (!name) {
      setError('分类名称不能为空');
      return;
    }
    if (name === c.name) {
      setEditingId(null);
      return;
    }
    setBusyId(c.id);
    setError('');
    try {
      const res = await fetch(`/api/categories/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || '重命名失败');
        return;
      }
      setEditingId(null);
      await load();
      onChanged();
    } catch {
      setError('网络错误，请重试');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (c: Category) => {
    setBusyId(c.id);
    setError('');
    try {
      const res = await fetch(`/api/categories/${c.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || '删除分类失败');
        return;
      }
      setConfirmId(null);
      await load();
      onChanged();
    } catch {
      setError('网络错误，请重试');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass w-full max-w-md rounded-2xl p-6 max-h-[85vh] flex flex-col" role="dialog" aria-label="管理分类">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-serif text-xl font-bold">管理分类</h2>
            <p className="text-muted text-xs mt-0.5">分类用于菜谱归类与筛选</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-muted hover:text-foreground hover:bg-surface-hover transition-colors"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && <p className="mb-3 text-xs text-red-500">{error}</p>}

        <div className="flex gap-2 mb-4">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAdd();
            }}
            placeholder="新增分类，例如：家常菜"
            className="flex-1 px-3 py-2 rounded-lg bg-surface border border-border text-sm focus:outline-none focus:border-primary/40 transition-colors"
          />
          <button
            type="button"
            onClick={handleAdd}
            disabled={busyId === 'new'}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary-light transition-colors disabled:opacity-50"
          >
            {busyId === 'new' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            新增
          </button>
        </div>

        <div className="flex-1 overflow-y-auto -mx-1 px-1">
          {loading ? (
            <div className="py-8 text-center text-muted text-sm">加载中…</div>
          ) : list.length === 0 ? (
            <div className="py-8 text-center text-muted text-sm">还没有分类，先在上方新增一个吧</div>
          ) : (
            <ul className="space-y-2">
              {list.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2 border-b border-border last:border-0">
                  {editingId === c.id ? (
                    <>
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRename(c);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-surface border border-border text-sm focus:outline-none focus:border-primary/40"
                      />
                      <button
                        type="button"
                        onClick={() => handleRename(c)}
                        disabled={busyId === c.id}
                        className="p-1.5 rounded-lg text-primary hover:bg-primary/10 transition-colors disabled:opacity-50"
                        title="保存"
                      >
                        {busyId === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 rounded-lg text-muted hover:bg-surface-hover transition-colors"
                        title="取消"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="flex-1 text-sm">{c.name}</span>
                      {confirmId === c.id ? (
                        <>
                          <span className="text-xs text-muted">删除？菜谱会保留</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(c)}
                            disabled={busyId === c.id}
                            className="px-2 py-1 rounded-lg bg-red-500 text-white text-xs hover:bg-red-600 transition-colors disabled:opacity-50"
                          >
                            {busyId === c.id ? '删除中…' : '确认'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="px-2 py-1 rounded-lg border border-border text-xs text-muted hover:text-foreground transition-colors"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(c)}
                            className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-surface-hover transition-colors"
                            title="重命名"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmId(c.id);
                              setEditingId(null);
                            }}
                            className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-surface-hover transition-colors"
                            title="删除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-4 text-[11px] text-muted leading-relaxed">
          重命名会同步更新该分类下菜谱的分类名；删除分类不会删除菜谱，只会把菜谱的分类清空。
        </p>
      </div>
    </div>
  );
}
