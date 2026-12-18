import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { createSeedData } from '../src/data/seedData.js';
import { storageService } from '../src/services/storageService.js';
import { readHealthFile } from '../src/services/appleHealthFile.js';
import { healthWindow, planHealthImport, mergeHealthRows, manualHealthStats } from '../src/utils/appleHealth.js';
import { toLocalDateStr } from '../src/utils/dateAndCalc.js';

const date = '2026-02-01';
const time = (hour, minute = 0) => new Date(2026, 1, 1, hour, minute).getTime();
const range = healthWindow(7, ['weight', 'sleep', 'workout'], time(21));
const noon = time(12);
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [<!ELEMENT HealthData ANY>]>
<HealthData locale="zh_CN">
<Me HKCharacteristicTypeIdentifierBiologicalSex="not imported" />
<Record type="HKQuantityTypeIdentifierHeartRate" value="170" unit="count/min"/>
<Record type="HKQuantityTypeIdentifierBodyMass" unit="lb" startDate="2026-02-01 07:05:00 +0800" value="154.32" sourceName="private"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" startDate="2026-01-31 23:45:00 +0800" endDate="2026-02-01 06:48:00 +0800" value="HKCategoryValueSleepAnalysisAsleepCore" />
<Workout workoutActivityType="HKWorkoutActivityTypeRunning" startDate="2026-02-01 08:00:00 +0800" endDate="2026-02-01 08:50:00 +0800" duration="43" durationUnit="min">
  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" sum="836.8" unit="kJ"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierBasalEnergyBurned" sum="55" unit="kcal"/>
</Workout>
</HealthData>`;

test('Apple Health XML, ZIP and selected types use the same local, minimal records', async () => {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await writer.add('apple_health_export/export_cda.xml', new TextReader('<Other/>'));
  await writer.add('apple_health_export/导出.xml', new TextReader(xml));
  const zip = await writer.close();
  const samples = await readHealthFile(zip, range);
  assert.deepEqual(samples, await readHealthFile(new Blob([xml]), range));
  assert.equal(samples.length, 3);
  assert.ok(!JSON.stringify(samples).includes('private'));
  const data = mergeHealthRows(createSeedData(), planHealthImport(samples, createSeedData(), range).rows);
  assert.equal(data.weightLogs[0].weightKg, 70);
  assert.equal(data.weightLogs[0].date, toLocalDateStr(new Date('2026-02-01T07:05:00+08:00')));
  assert.equal(data.sleepLogs[0].durationMin, 423);
  assert.equal(data.workoutLogs[0].caloriesBurned, 200);
  assert.equal(data.workoutLogs[0].durationMin, 43);
  assert.equal(data.workoutLogs[0].name, '跑步');
  const weights = await readHealthFile(zip, healthWindow(7, ['weight'], time(21)));
  assert.deepEqual(weights.map((sample) => sample.kind), ['weight']);
  await assert.rejects(readHealthFile(new Blob(['<HealthData><Record>']), range));
  await assert.rejects(readHealthFile(new Blob(['<Other/>']), range));
  await assert.rejects(readHealthFile(new Blob(['{}']), range));
});

test('overlapping sleep stages count once, exclude awake time and stay on the local wake date', () => {
  const sleep = (start, end, state = 'asleep') => ({ kind: 'sleep', start, end, state });
  const values = [
    sleep(time(-2), time(9), 'inBed'),
    sleep(time(-1), time(7)),
    sleep(time(-1), time(2)), sleep(time(2, 30), time(7)),
    sleep(time(2), time(2, 30), 'awake'), sleep(time(13), time(13, 32))
  ];
  const selection = healthWindow(1, ['sleep'], time(21));
  const data = createSeedData();
  const logs = mergeHealthRows(data, planHealthImport(values, data, selection).rows).sleepLogs;
  const main = logs.find((record) => !record.isNap);
  assert.equal(logs.length, 2);
  assert.deepEqual([main.date, main.bedtime, main.wakeTime, main.durationMin, main.quality], [date, '23:00', '07:00', 450, 0]);
  assert.equal(logs.find((record) => record.isNap).durationMin, 32);
});

test('latest daily weight wins, manual data survives, repeat imports after backup restore add nothing', () => {
  const data = createSeedData();
  data.weightLogs = [{ id: 'manual', date, weightKg: 63, time: '08:00', tag: '晨起空腹' }];
  const samples = [
    { kind: 'weight', start: time(7), kg: 70 },
    { kind: 'weight', start: time(-12), kg: 68 },
    { kind: 'weight', start: time(-10), kg: 69.234 },
    { kind: 'weight', start: time(26), kg: 71 },
    { kind: 'weight', start: time(-300), kg: 60 },
    { kind: 'workout', start: noon, end: time(13), activity: 'Running', kcal: 275 },
    { kind: 'workout', start: noon, end: time(13), activity: 'Running', kcal: 275 },
    { kind: 'sleep', start: time(-2), end: time(7), state: 'asleep' }
  ];
  const { rows } = planHealthImport(samples, data, range);
  assert.equal(rows.length, 3);
  const saved = mergeHealthRows(data, rows);
  assert.equal(saved.weightLogs.find((l) => l.date === date).weightKg, 63);
  assert.equal(saved.weightLogs.find((l) => l.date === '2026-01-31').weightKg, 69.2);
  const restored = storageService.parseBackup(JSON.stringify(saved));
  assert.equal(planHealthImport(samples, restored, range).rows.length, 0);
  assert.equal(mergeHealthRows(restored, rows).workoutLogs.length, 1);
  assert.equal(restored.workoutLogs[0].source, 'appleHealth');
  assert.deepEqual(manualHealthStats(restored, date), { sleepMinutes: 0, todayBurned: 0, currentWeight: 63 });
});

test('manual sleep and workouts take precedence and missing workout energy is not invented', () => {
  const data = createSeedData();
  data.sleepLogs = [{ date, bedtime: '22:00', wakeTime: '07:00', durationMin: 540, isNap: false }];
  data.workoutLogs = [{ date, time: '12:00', presetKey: 'running', durationMin: 40, caloriesBurned: 260 }];
  const samples = [
    { kind: 'sleep', start: time(-1), end: time(6), state: 'asleep' },
    { kind: 'workout', start: noon, end: time(12, 40), activity: 'Running', kcal: 320 },
    { kind: 'workout', start: time(15), end: time(16), activity: 'TraditionalStrengthTraining' }
  ];
  const plan = planHealthImport(samples, data, range);
  assert.equal(plan.rows.length, 1);
  const result = mergeHealthRows(data, plan.rows);
  const added = result.workoutLogs.find((row) => row.source === 'appleHealth');
  assert.equal(added.category, 'anaerobic');
  assert.equal(added.caloriesBurned, 0);
  assert.deepEqual(manualHealthStats(result, date), { sleepMinutes: 540, todayBurned: 260, currentWeight: 70 });
});

test('local midnight, selective preview and manual AI totals stay independent of imports', () => {
  const today = healthWindow(1, ['weight', 'workout'], time(21));
  assert.equal(today.start, time(0));
  assert.equal(today.sleepStart, time(-24));
  const data = createSeedData();
  const { rows } = planHealthImport([
    { kind: 'weight', start: time(0) - 1, kg: 69 },
    { kind: 'weight', start: time(0), kg: 72 },
    { kind: 'sleep', start: time(-1), end: time(6), state: 'asleep' },
    { kind: 'workout', start: time(10), end: time(11), activity: 'Cycling', kcal: 378 },
    { kind: 'workout', start: time(10, 2), end: time(11), activity: 'Other' }
  ], data, today);
  assert.equal(rows.length, 2);
  const selected = mergeHealthRows(data, rows.filter((row) => row.kind === 'workout'));
  assert.equal(selected.workoutLogs[0].caloriesBurned, 378);
  assert.equal(selected.weightLogs.length, 0);
  const result = mergeHealthRows(data, rows);
  assert.equal(result.weightLogs[0].weightKg, 72);
  assert.deepEqual(manualHealthStats(result, date), { sleepMinutes: 0, todayBurned: 0, currentWeight: 70 });
  assert.equal(data.workoutLogs.length, 0);
});

test('a clinical document alone is not an export and external entities are never loaded', async () => {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await writer.add('apple_health_export/export_cda.xml', new TextReader('<ClinicalDocument/>'));
  await assert.rejects(readHealthFile(await writer.close(), range));
  const invalid = '<!DOCTYPE HealthData [<!ENTITY example SYSTEM "urn:example">]><HealthData>&example;</HealthData>';
  await assert.rejects(readHealthFile(new Blob([invalid]), range));
});
