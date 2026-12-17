import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedData } from '../src/data/seedData.js';
import { storageService } from '../src/services/storageService.js';
import { calculateAutoTargets } from '../src/utils/calorieCalc.js';
import { getDisciplineProgress } from '../src/utils/disciplineProgress.js';

function legacyCycle() {
  const data = createSeedData();
  data.version = 5;
  delete data.targetSnapshots;
  Object.assign(data.settings, { cycleStartDate: '2024-02-27', cycleEndDate: '2024-03-02', cycleTotalDays: 5 });
  data.trainingPlan = { days: [{ id: 'rest', parts: ['休息'] }], offsetDays: 0 };
  for (const date of ['2024-02-27', '2024-02-28', '2024-02-29']) {
    data.mealLogs.push({
      id: 'meal-' + date, date, time: '12:00', mealType: 'lunch', foodId: '', name: '午餐',
      portionText: '150g', grams: 150, calories: 1700, protein: 60, carbs: 230, fat: 60
    });
    data.waterLogs.push({ id: 'water-' + date, date, time: '15:00', ml: 2000, label: '饮水' });
  }
  return data;
}

const targets = calculateAutoTargets({ currentWeight: 70 });

test('an unfinished day keeps yesterday’s streak and rate while the calendar advances', () => {
  const data = legacyCycle();
  const morning = getDisciplineProgress(data, targets, '2024-03-01');
  assert.equal(morning.eligibleDays, 4);
  assert.equal(morning.streak, 3);
  assert.equal(morning.rate, 100);
  assert.equal(morning.days[3].completedCount, 1);
  assert.equal(getDisciplineProgress(data, targets, '2024-03-02').streak, 0);
  assert.equal(getDisciplineProgress(data, targets, '2024-03-02').rate, 75);
  assert.equal(getDisciplineProgress(data, targets, '2024-02-29').streak, 3);
});

test('past goals survive new weight, goal and training plans, and backfilled logs still count', () => {
  const data = storageService.parseBackup(JSON.stringify(legacyCycle()));
  data.trainingPlan = { days: [{ id: 'train', parts: ['腿'] }], offsetDays: 0 };
  const newTargets = calculateAutoTargets({ currentWeight: 72, goalType: 'gain_mild' });
  const progress = () => getDisciplineProgress(data, newTargets, '2024-03-01');
  assert.equal(progress().completedDays, 3);
  assert.equal(progress().days[3].restDay, false);
  const removed = data.waterLogs.pop();
  assert.equal(progress().completedDays, 2);
  assert.equal(progress().streak, 0);
  data.waterLogs.push(removed);
  assert.equal(progress().streak, 3);
});

test('migration uses the most recent weight available on each date, then preserves those goals on restore', () => {
  const legacy = legacyCycle();
  legacy.weightLogs.push({ id: 'weight', date: '2024-02-29', time: '07:00', weightKg: 72, tag: '晨起空腹' });
  const migrated = storageService.parseBackup(JSON.stringify(legacy));
  migrated.weightLogs = [];
  const restored = storageService.parseBackup(JSON.stringify(migrated));
  const progress = getDisciplineProgress(restored, targets, '2024-03-01');
  assert.deepEqual(progress.days.slice(0, 3).map((day) => day.hydrationMet), [true, true, false]);
});
