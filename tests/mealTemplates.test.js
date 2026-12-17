import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedData } from '../src/data/seedData.js';
import { BUILTIN_FOODS } from '../src/data/foodCatalog.js';
import { isMealTemplate, storageService } from '../src/services/storageService.js';
import { foodNutrition, mealItem, resizeMeal } from '../src/utils/mealAmounts.js';

const template = {
  id: 'combo1', name: '训练餐', mealType: 'lunch',
  items: [
    { foodId: 'f_s01', name: '米饭(熟)', grams: 100, portionText: '100g', calories: 116, protein: 2.6, carbs: 25.9, fat: 0.3 },
    { foodId: '', name: 'AI 估算', grams: 80, portionText: '80g', calories: 90, protein: 10, carbs: 6, fat: 3 }
  ]
};

test('legacy backups start with an empty template list and keep existing foods', () => {
  const data = createSeedData();
  data.version = 5;
  delete data.mealTemplates;
  data.mealLogs = [{ ...template.items[0], id: 'm1', time: '07:00', date: '2024-03-01', mealType: 'breakfast' }];
  const restored = storageService.parseBackup(JSON.stringify(data));
  assert.deepEqual(restored.mealTemplates, []);
  assert.deepEqual(restored.mealLogs, data.mealLogs);
});

test('an exported template works without the source logs or catalog', () => {
  const data = { ...createSeedData(), mealTemplates: [template] };
  assert.deepEqual(storageService.parseBackup(JSON.stringify(data)).mealTemplates, [template]);
});

test('each built-in food has a valid, consistent portion when added directly or resized', () => {
  for (const food of BUILTIN_FOODS) {
    const item = mealItem({ foodId: food.id, name: food.name, grams: 100, ...foodNutrition(food, 100) });
    const adjusted = resizeMeal(item, 135, food);
    assert.ok(isMealTemplate({ ...template, items: [adjusted] }), food.name);
    assert.deepEqual(adjusted, { ...item, grams: 135, portionText: '135g', ...foodNutrition(food, 135) });
  }
});

test('reject invalid template portions before they can corrupt daily totals', () => {
  const invalidItem = { ...template.items[0], grams: 0 };
  const data = { ...createSeedData(), mealTemplates: [{ ...template, items: [invalidItem] }] };
  assert.throws(() => storageService.parseBackup(JSON.stringify(data)), /套餐/);
});

test('a reusable portion excludes record IDs, dates and transient AI fields', () => {
  const item = template.items[0];
  const entry = { ...item, id: 'm1', date: '2026-01-01', time: '08:00', tempId: 'test', mealType: 'lunch' };
  assert.deepEqual(mealItem(entry), item);
  const scaled = resizeMeal(entry, 150, { ...item, kcalPer100g: 116 });
  assert.deepEqual([scaled.id, scaled.portionText, scaled.calories, scaled.protein], ['m1', '150g', 174, 3.9]);
  assert.equal(entry.grams, 100);
});

test('changing a saved AI portion back to its original size does not compound rounding', () => {
  const original = template.items[1];
  const small = mealItem(resizeMeal(original, 5));
  const data = { ...createSeedData(), mealTemplates: [{ ...template, items: [small] }] };
  const restored = storageService.parseBackup(JSON.stringify(data));
  const full = resizeMeal(restored.mealTemplates[0].items[0], original.grams);
  for (const key of ['calories', 'protein', 'carbs', 'fat']) assert.equal(full[key], original[key], key);
});
