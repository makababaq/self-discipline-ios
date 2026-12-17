import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_FOODS, FOOD_CATEGORIES } from '../src/data/foodCatalog.js';
import { getRecentFoods } from '../src/utils/recentFoods.js';

test('the library includes breakfast, lunch boxes, sauces and fresh ingredients with common aliases', () => {
  for (const [name, category, alias] of [
    ['水晶虾饺', '早餐点心', 'xiajiao'],
    ['皮蛋瘦肉粥', '粥饭便当', 'pdsrz'],
    ['滑蛋虾仁饭', '粥饭便当', '虾仁滑蛋'],
    ['橄榄油', '油脂调料', 'ganlanyou'],
    ['芒果', '水果', 'mangguo'],
    ['菜花', '蔬菜菌菇', '花椰菜']
  ]) {
    const food = BUILTIN_FOODS.find((item) => item.name === name);
    assert.ok(food, name);
    assert.equal(food.category, category);
    assert.ok(food.keywords.includes(alias));
  }
});

test('all built-ins have unique identities, a visible category and usable nutrition and portions', () => {
  const ids = new Set();
  const names = new Set();
  for (const item of BUILTIN_FOODS) {
    const name = item.name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    assert.ok(item.id && !ids.has(item.id), item.id);
    assert.ok(name && !names.has(name), name);
    ids.add(item.id);
    names.add(name);
    assert.ok(FOOD_CATEGORIES.includes(item.category), name);
    assert.ok(item.unitName && item.unitGrams > 0 && Number.isFinite(item.unitGrams), name);
    for (const field of ['kcalPer100g', 'protein', 'carbs', 'fat']) {
      assert.ok(Number.isFinite(item[field]) && item[field] >= 0, name + ' ' + field);
    }
  }
});

test('both legacy and new IDs resolve in recent foods', () => {
  const logs = ['f_s01', 'exp_home_01', 'fdc_169910'].map((foodId) => ({
    foodId, date: '2026-01-01', time: '12:00'
  }));
  const recent = getRecentFoods(logs, BUILTIN_FOODS, '2026-01-02');
  assert.deepEqual(recent.map(({ name }) => name), ['芒果', '番茄炒蛋', '米饭(熟)']);
});
