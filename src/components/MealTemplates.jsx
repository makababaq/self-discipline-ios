import { useState } from 'react';
import { BookmarkPlus, ChevronRight, Plus, X } from 'lucide-react';
import { MEAL_SECTIONS } from '../data/exercisePresets.js';
import { haptic } from '../utils/haptics.js';
import { optionsForAmount, resizeMeal } from '../utils/mealAmounts.js';
import { BottomSheet } from './CommonUI.jsx';
import { WheelPickerSheet } from './WheelPickerSheet.jsx';

const mealLabel = (type) => MEAL_SECTIONS.find(({ key }) => key === type).label;
const totalKcal = (items) => items.reduce((sum, item) => sum + item.calories, 0);

export function MealTypeChips({ value, onChange }) {
  return (
    <div role="group" aria-label="餐次" className="grid grid-cols-4 gap-1.5">
      {MEAL_SECTIONS.map(({ key, label }) => (
        <button
          key={key} type="button" aria-pressed={value === key}
          onClick={() => {
            if (value === key) return;
            onChange(key);
            void haptic.tap();
          }}
          className={`rounded-full border px-2 py-1.5 text-xs font-semibold transition active:scale-95 ${
            value === key ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SaveTemplateButton({ label, onClick }) {
  return (
    <button
      type="button" aria-haspopup="dialog" aria-label={`将${label}存为套餐`}
      onClick={onClick}
      className="flex items-center gap-1 rounded-full px-2 py-2 text-xs font-semibold text-slate-500 active:bg-slate-100"
    >
      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />存为套餐
    </button>
  );
}

export function MealTemplateStrip({ templates, onOpen, onUse }) {
  if (!templates.length) return null;
  return (
    <section aria-label="常用套餐" className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[13px] font-bold text-slate-800">
          常用套餐{templates.length > 2 && <span className="ml-1.5 text-xs font-medium text-slate-500">{templates.length} 组</span>}
        </h3>
        <span className="text-[11px] text-slate-500">点名称调整 · 点 ＋ 记入</span>
      </div>
      <div className="flex snap-x gap-2 overflow-x-auto overscroll-none no-scrollbar">
        {templates.map((template) => (
          <div key={template.id} className="flex w-[calc(50%_-_0.25rem)] min-w-[8.5rem] max-w-[13rem] shrink-0 snap-start items-center rounded-2xl border border-slate-100 bg-white">
            <button
              type="button" aria-label={`查看套餐${template.name}`} aria-haspopup="dialog"
              className="min-w-0 flex-1 py-2.5 pl-2.5 text-left active:opacity-60"
              onClick={() => onOpen(template)}
            >
              <span className="block truncate text-[13px] font-bold text-slate-900">{template.name}</span>
              <span className="block text-[10px] tabular-nums text-slate-500">
                {mealLabel(template.mealType)} · {totalKcal(template.items)} kcal
              </span>
            </button>
            <button
              type="button" aria-label={`一键记入${template.name}`} onClick={() => onUse(template)}
              className="flex h-11 w-11 shrink-0 items-center justify-center text-orange-600 transition active:scale-95"
            >
              <Plus className="h-8 w-8 rounded-full bg-orange-50 p-1.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function nameOptions(templates, initial, items, mealType) {
  const used = new Set(templates.filter(({ id }) => id !== initial.id).map(({ name }) => name));
  function available(base, letter = false) {
    let index = 0;
    let name;
    do {
      const suffix = letter && index < 26 ? String.fromCharCode(65 + index) : index ? index + 1 : '';
      name = `${base} ${suffix}`.trim();
      index += 1;
    } while (used.has(name));
    return name;
  }
  const foods = items.slice(0, 2).map(({ name }) => name).join('＋');
  return [...new Set([
    initial.name, available(foods), available(mealLabel(mealType), true), available('训练餐'), available('日常外卖')
  ].filter(Boolean))];
}

export function MealTemplateSheet({ initial, templates, allFoods, dateLabel, onClose, onUse, onSave, onDelete }) {
  const [mealType, setMealType] = useState(initial.mealType);
  const [chosenName, setChosenName] = useState(initial.name);
  const [items, setItems] = useState(initial.items);
  const [editingIndex, setEditingIndex] = useState(null);
  const editing = editingIndex === null ? null : items[editingIndex];
  const names = nameOptions(templates, initial, items, mealType);
  const name = names.includes(chosenName) ? chosenName : names[0];
  const draft = { id: initial.id, name, mealType, items };

  function applyGrams({ grams }) {
    const food = allFoods.find(({ id }) => id === editing.foodId);
    setItems(items.map((item, index) => index === editingIndex ? resizeMeal(item, grams, food) : item));
    setEditingIndex(null);
  }

  return (
    <>
      <BottomSheet
        open inactive={Boolean(editing)} onClose={onClose}
        title={initial.id ? '常用套餐' : '存为套餐'}
        subtitle={initial.id ? '点「更新套餐」才会改动原套餐' : '仅保存套餐，不会增加饮食记录'}
        bodyClassName="px-4 py-4 space-y-4"
      >
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500">套餐名称</p>
          <div role="group" aria-label="套餐名称" className="flex flex-wrap gap-1.5">
            {names.map((label) => (
              <button
                key={label} type="button" aria-pressed={name === label}
                onClick={() => { setChosenName(label); void haptic.tap(); }}
                className={`max-w-full truncate rounded-full px-3 py-2 text-xs font-semibold transition active:scale-95 ${
                  label === name ? 'bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <MealTypeChips value={mealType} onChange={setMealType} />
        <ul className="divide-y divide-slate-100 rounded-2xl bg-slate-50 pl-3 pr-1">
          {items.map((item, index) => (
            <li key={index} className="flex items-center gap-1">
              <button
                type="button" aria-label={`调整${item.name}份量`} aria-haspopup="dialog"
                onClick={() => setEditingIndex(index)}
                className="flex min-w-0 flex-1 items-center gap-2 py-2.5 text-left text-[13px] font-semibold text-slate-800 active:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.name}</span>
                  <span className="block text-[11px] font-normal tabular-nums text-slate-500">{item.calories} kcal</span>
                </span>
                <span className="flex items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-xs tabular-nums">
                  {item.grams} g <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                </span>
              </button>
              {items.length > 1 && (
                <button
                  type="button" aria-label={`移除${item.name}`}
                  onClick={() => setItems(items.filter((_, i) => i !== index))}
                  className="flex h-10 w-10 items-center justify-center text-slate-400 active:text-rose-600"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            if (initial.id) onUse(draft);
            else onSave(draft);
            onClose();
          }}
          className="w-full rounded-xl bg-slate-900 px-3 py-3.5 text-sm font-bold text-white transition active:scale-[0.98]"
        >
          {initial.id ? `一键记入 · ${dateLabel}${mealLabel(mealType)} · ${totalKcal(items)} kcal` : '保存套餐'}
        </button>
        {initial.id && (
          <div className="flex justify-between text-xs font-semibold">
            <button type="button" onClick={() => { onDelete(); onClose(); }} className="px-3 py-2 text-rose-600">删除套餐</button>
            <button type="button" onClick={() => { onSave(draft); onClose(); }} className="rounded-full bg-slate-100 px-3 py-2 text-slate-700">更新套餐</button>
          </div>
        )}
      </BottomSheet>
      {editing && (
        <WheelPickerSheet
          open title="调整份量" subtitle={editing.name}
          initialValues={{ grams: editing.grams }}
          columns={[{ id: 'grams', label: '克数', options: optionsForAmount('grams', editing.grams) }]}
          onClose={() => setEditingIndex(null)} onConfirm={applyGrams}
        />
      )}
    </>
  );
}
