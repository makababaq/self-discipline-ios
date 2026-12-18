import { addDays, getCurrentTimeStr, parseLocalDate, toLocalDateStr } from './dateAndCalc.js';
import { WORKOUT_PRESETS } from '../data/exercisePresets.js';

const minute = 60000;
const dateOf = (timestamp) => toLocalDateStr(new Date(timestamp));
const timeOf = (timestamp) => getCurrentTimeStr(new Date(timestamp));
const source = 'appleHealth';
const collections = { weight: 'weightLogs', sleep: 'sleepLogs', workout: 'workoutLogs' };

export function healthWindow(days, kinds, now = Date.now()) {
  const start = parseLocalDate(addDays(dateOf(now), 1 - days)).getTime();
  const sleepStart = parseLocalDate(addDays(dateOf(start), -1)).getTime();
  return { kinds, start, sleepStart, end: now };
}

export function inHealthWindow(sample, range) {
  const { kind, start, end } = sample;
  if (!range.kinds.includes(kind) || !Number.isFinite(start) || start > range.end) return false;
  if (kind === 'weight') return start >= range.start && Number.isFinite(sample.kg) && sample.kg > 0;
  if (!Number.isFinite(end) || end <= start || end > range.end) return false;
  if (kind === 'sleep') {
    return start >= range.sleepStart && ['awake', 'asleep'].includes(sample.state);
  }
  return kind === 'workout' && start >= range.start;
}

const activities = {
  Running: ['跑步', 'running'], Walking: ['步行', 'brisk_walk'], Cycling: ['骑行', 'cycling'],
  Swimming: ['游泳', 'swimming'], Rowing: ['划船', 'rowing'], Elliptical: ['椭圆机', 'elliptical'],
  JumpRope: ['跳绳', 'jump_rope'], Badminton: ['羽毛球', 'badminton'], Hiking: ['徒步', 'incline_walk'],
  HighIntensityIntervalTraining: ['高强度间歇训练', 'hiit'], TraditionalStrengthTraining: ['传统力量训练', 'machines'],
  FunctionalStrengthTraining: ['功能性力量训练', 'dumbbell'], CoreTraining: ['核心训练', 'core'],
  Pilates: ['普拉提', 'pilates'], Yoga: ['瑜伽'], Dance: ['舞蹈'], Soccer: ['足球'],
  Basketball: ['篮球'], TableTennis: ['乒乓球'], Tennis: ['网球'], StairClimbing: ['爬楼梯'],
  MindAndBody: ['身心训练'], Cooldown: ['放松整理'], MixedCardio: ['混合有氧']
};

function workoutLog(sample) {
  const [name, presetKey = 'apple_other'] = Object.prototype.hasOwnProperty.call(activities, sample.activity)
    ? activities[sample.activity] : ['其他训练'];
  const strength = WORKOUT_PRESETS.anaerobic.find((item) => item.key === presetKey);
  const preset = strength ?? WORKOUT_PRESETS.cardio.find((item) => item.key === presetKey);
  const { start, end, minutes, kcal } = sample;
  const elapsedMinutes = (end - start) / minute;
  const duration = Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, elapsedMinutes) : elapsedMinutes;
  const hasEnergy = Number.isFinite(kcal) && kcal >= 0;
  return {
    id: `ah-workout-${start}`, source, date: dateOf(start), time: timeOf(start),
    name, category: strength ? 'anaerobic' : 'cardio', presetKey, intensity: 'medium',
    met: preset?.met.medium ?? 0, durationMin: Math.max(1, Math.round(duration)),
    caloriesBurned: hasEnergy ? Math.round(kcal) : 0, energyMissing: !hasEnergy
  };
}

// Count the union of overlapping sleep stages, subtracting known awake intervals.
function sleepLogs(samples, range) {
  const events = [];
  for (const { start, end, state } of samples) {
    events.push([start, state, 1], [end, state, -1]);
  }
  events.sort((a, b) => a[0] - b[0]);
  const counts = { asleep: 0, awake: 0 };
  const sessions = [];
  let previous = 0;
  for (const [time, state, delta] of events) {
    if (counts.asleep && !counts.awake && time > previous) {
      let session = sessions[sessions.length - 1];
      if (!session || previous - session.end > 90 * minute) {
        session = { start: previous, duration: 0 };
        sessions.push(session);
      }
      session.duration += time - previous;
      session.end = time;
    }
    counts[state] += delta;
    previous = time;
  }
  const mainDates = new Set();
  const logs = [];
  for (const session of sessions.sort((a, b) => b.duration - a.duration)) {
    const { start, end, duration } = session;
    const durationMin = Math.round(duration / minute);
    if (end < range.start || durationMin < 1 || durationMin >= 1440) continue;
    const date = dateOf(end);
    const hour = new Date(start).getHours();
    const daytimeNap = hour >= 10 && hour < 19 && durationMin <= 180 && dateOf(start) === date;
    const isNap = daytimeNap || mainDates.has(date);
    if (!isNap) mainDates.add(date);
    logs.push({
      id: `ah-sleep-${start}`, source, date, bedtime: timeOf(start), wakeTime: timeOf(end),
      durationMin, isNap, quality: 0, tags: []
    });
  }
  return logs;
}

const clockMinutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

function conflicts(kind, log, existing) {
  return existing.some((other) => {
    if (log.id === other.id) return true;
    if (other.date !== log.date) return false;
    if (kind === 'weight') return true;
    if (kind === 'sleep') {
      if (!log.isNap && !other.isNap) return true;
      const a = clockMinutes(log.wakeTime);
      const b = clockMinutes(other.wakeTime);
      return a - log.durationMin < b && b - other.durationMin < a;
    }
    const a = clockMinutes(log.time);
    const b = clockMinutes(other.time);
    const overlap = Math.min(a + log.durationMin, b + other.durationMin) - Math.max(a, b);
    if (overlap >= Math.min(log.durationMin, other.durationMin) * 0.8) return true;
    // A manually logged workout often carries the time it finished.
    return other.source !== source && other.presetKey === log.presetKey &&
      Math.abs(other.durationMin - log.durationMin) <= 5 && Math.abs(a + log.durationMin - b) <= 10;
  });
}

export function planHealthImport(samples, data, range) {
  const weights = new Map();
  const sleep = [];
  const workouts = [];
  for (const sample of samples) {
    if (!inHealthWindow(sample, range)) continue;
    if (sample.kind === 'weight') {
      const date = dateOf(sample.start);
      if (sample.kg >= 25 && sample.kg <= 250 && (!weights.has(date) || weights.get(date).start < sample.start)) {
        weights.set(date, sample);
      }
    } else if (sample.kind === 'sleep') sleep.push(sample);
    else workouts.push(workoutLog(sample));
  }
  const candidates = {
    weight: Array.from(weights, ([date, { kg, start }]) => ({
      id: `ah-weight-${date}`, source, date, weightKg: Math.round(kg * 10) / 10,
      tag: 'Apple 健康', time: timeOf(start)
    })),
    sleep: sleepLogs(sleep, range),
    workout: workouts.sort((a, b) => Number(a.energyMissing) - Number(b.energyMissing))
  };
  const rows = [];
  let skipped = 0;
  for (const [kind, logs] of Object.entries(candidates)) {
    const existing = [...data[collections[kind]]];
    for (const log of logs) {
      if (conflicts(kind, log, existing)) {
        skipped += 1;
        continue;
      }
      rows.push({ kind, log });
      existing.push(log);
    }
  }
  rows.sort((a, b) => b.log.date.localeCompare(a.log.date));
  return { rows, skipped };
}

export function mergeHealthRows(data, rows) {
  const result = { ...data };
  for (const [kind, key] of Object.entries(collections)) {
    const added = [];
    for (const row of rows) {
      if (row.kind === kind && !conflicts(kind, row.log, data[key]) && !conflicts(kind, row.log, added)) {
        added.push(row.log);
      }
    }
    if (added.length) result[key] = [...added, ...data[key]];
  }
  return result;
}

// Imported measurements must not become part of the automatic third-party AI request.
export function manualHealthStats(data, today) {
  const manual = (log) => log.source !== source && log.date === today;
  const latest = data.weightLogs.filter((log) => log.source !== source && log.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time))[0];
  return {
    currentWeight: latest?.weightKg ?? data.settings.profile.referenceWeight,
    todayBurned: data.workoutLogs.reduce((sum, log) => manual(log) ? sum + log.caloriesBurned : sum, 0),
    sleepMinutes: data.sleepLogs.reduce((sum, log) => manual(log) ? sum + log.durationMin : sum, 0)
  };
}
