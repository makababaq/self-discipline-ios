import { calculateAutoTargets } from './calorieCalc.js';
import { addDays, diffDays } from './dateAndCalc.js';
import { getTrainingSchedule } from './trainingPlan.js';

// Freeze the rules, not the result. Backdated corrections still affect the day they belong to.
export function captureDailyTargets(data, todayStr) {
  const { cycleStartDate, cycleEndDate, profile } = data.settings;
  const lastDate = todayStr < cycleEndDate ? todayStr : cycleEndDate;
  const lastIndex = diffDays(cycleStartDate, lastDate);
  if (lastIndex < 0) return data;

  const snapshots = { ...data.targetSnapshots };
  const weights = [...data.weightLogs].sort((a, b) =>
    a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
  );
  let weightIndex = 0;
  let weightKg = profile.referenceWeight;
  for (let index = 0; index <= lastIndex; index += 1) {
    const date = addDays(cycleStartDate, index);
    if (date < todayStr && snapshots[date]) continue;

    // Older backups have dated weights, but only one profile and training plan.
    while (weightIndex < weights.length && weights[weightIndex].date <= date) {
      weightKg = weights[weightIndex].weightKg;
      weightIndex += 1;
    }
    const { targetCalories, goalMode, recommendedWater, macros } = calculateAutoTargets({
      ...profile, currentWeight: weightKg
    });
    const restDay = getTrainingSchedule(data.trainingPlan, cycleStartDate, date).status === 'rest';
    snapshots[date] = { weightKg, targetCalories, goalMode, recommendedWater, macros, restDay };
    if (weights[weightIndex - 1]?.source === 'appleHealth') snapshots[date].healthWeight = true;
  }
  return { ...data, targetSnapshots: snapshots };
}
