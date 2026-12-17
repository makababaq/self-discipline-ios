import { useEffect, useState } from 'react';
import { haptic } from '../utils/haptics.js';

const labels = {
  mealTemplates: '常用套餐',
  mealLogs: '饮食记录',
  waterLogs: '饮水记录',
  workoutLogs: '训练记录',
  sleepLogs: '睡眠记录',
  weightLogs: '体重记录',
  customFoods: '自定义食物'
};

function hasReplacement(collection, entries, removed) {
  return entries.some((entry) => {
    if (entry.id === removed.id) return true;
    if (entry.date !== removed.date) return false;
    if (collection === 'weightLogs') return true;
    return collection === 'sleepLogs' && !entry.isNap && !removed.isNap;
  });
}

export function useUndoDelete(data, setData, showToast) {
  const [deletions, setDeletions] = useState([]);
  const pendingDelete = deletions[deletions.length - 1];

  useEffect(() => {
    if (!pendingDelete) return;
    const timeout = setTimeout(() => {
      const now = Date.now();
      setDeletions((items) => items.filter((item) => item.expires > now));
    }, Math.max(0, pendingDelete.expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [pendingDelete]);

  function deleteRecord(collection, id) {
    const entries = data[collection];
    const index = entries.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    const now = Date.now();
    const deletion = {
      collection, entry: entries[index], label: labels[collection],
      nextId: entries[index + 1]?.id, index, expires: now + 5000
    };
    setData((previous) => ({
      ...previous, [collection]: previous[collection].filter((entry) => entry.id !== id)
    }));
    setDeletions((items) => [...items.filter((item) => item.expires > now), deletion]);
    void haptic.delete();
  }

  function undoDelete() {
    if (!pendingDelete) return;
    const now = Date.now();
    setDeletions((items) => items.filter((item) => item !== pendingDelete && item.expires > now));
    if (pendingDelete.expires <= now) return;
    const { collection, entry, nextId, index } = pendingDelete;
    if (hasReplacement(collection, data[collection], entry)) {
      showToast('当天已有新记录，已保留新记录');
      return;
    }
    setData((previous) => {
      const entries = [...previous[collection]];
      const nextIndex = entries.findIndex((item) => item.id === nextId);
      entries.splice(nextIndex < 0 ? index : nextIndex, 0, entry);
      return { ...previous, [collection]: entries };
    });
    void haptic.tap();
    showToast('已恢复' + pendingDelete.label);
  }

  return { deleteRecord, pendingDelete, undoDelete, clearUndo: () => setDeletions([]) };
}
