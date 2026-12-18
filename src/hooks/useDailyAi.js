import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchDailyBrief, fetchDailyQuote } from '../utils/aiService.js';
import { toLocalDateStr } from '../utils/dateAndCalc.js';
import { getDisciplineProgress } from '../utils/disciplineProgress.js';
import { manualHealthStats } from '../utils/appleHealth.js';
import { calculateAutoTargets } from '../utils/calorieCalc.js';

export function useDailyAi({ data, todayStr, stats, trainingToday, activeTab, setData }) {
  const { aiConfig, aiCache, settings } = data;
  const { dailyBrief, dailyQuote } = aiCache;
  const { todayIntake, todayMeals, todayMacros } = stats;
  const { currentWeight, todayBurned, sleepMinutes } = useMemo(() => manualHealthStats(data, todayStr),
    [data.weightLogs, data.sleepLogs, data.workoutLogs, settings.profile, todayStr]);
  const targets = useMemo(() => calculateAutoTargets({ ...settings.profile, currentWeight }),
    [settings.profile, currentWeight]);
  const netCalories = todayIntake - todayBurned;
  const visible = aiConfig.enabled && Boolean(aiConfig.apiKey.trim());
  const configured = visible && Boolean(aiConfig.baseUrl.trim() && aiConfig.model.trim());
  const hasBriefData = todayMeals.length > 0 || sleepMinutes > 0;
  const { protein, carbs, fat } = todayMacros;
  const briefContext = useMemo(() => ({
    goalLabel: targets.goalLabel,
    targetCalories: targets.targetCalories,
    intakeKcal: todayIntake,
    burnedKcal: todayBurned,
    netKcal: netCalories,
    protein: Math.round(protein),
    carbs: Math.round(carbs),
    fat: Math.round(fat),
    targetProtein: targets.macros.protein,
    targetCarbs: targets.macros.carbs,
    targetFat: targets.macros.fat,
    sleepHours: Number((sleepMinutes / 60).toFixed(1)),
    targetSleep: settings.dailySleepGoalHours
  }), [targets, todayIntake, todayBurned, netCalories, protein, carbs, fat, sleepMinutes, settings.dailySleepGoalHours]);
  // Keep the cache key in sync with every value sent in the brief.
  const fingerprint = JSON.stringify([todayStr, todayMeals.length, sleepMinutes, briefContext]);
  const cachedBrief = dailyBrief.date === todayStr && dailyBrief.fingerprint === fingerprint ? dailyBrief.text : '';

  const [briefLoading, setBriefLoading] = useState(false);
  const [briefFailed, setBriefFailed] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const refreshRequested = useRef(false);
  const quoteAttemptDate = useRef('');

  useEffect(() => {
    const manual = refreshRequested.current;
    refreshRequested.current = false;
    setBriefFailed(false);
    if (!configured || !hasBriefData || (cachedBrief && !manual)) {
      setBriefLoading(false);
      return;
    }

    let active = true;
    setBriefLoading(true);
    const timer = setTimeout(async () => {
      try {
        const text = await fetchDailyBrief(aiConfig, briefContext);
        if (!active || toLocalDateStr() !== todayStr) return;
        setData((previous) => previous.aiConfig === aiConfig ? {
          ...previous,
          aiCache: { ...previous.aiCache, dailyBrief: { date: todayStr, fingerprint, text } }
        } : previous);
      } catch {
        if (active) setBriefFailed(true);
      } finally {
        if (active) setBriefLoading(false);
      }
    }, manual ? 0 : 1500);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [aiConfig, configured, hasBriefData, cachedBrief, todayStr, fingerprint, briefContext, refreshCount, setData]);

  useEffect(() => {
    if (activeTab !== 'planning' || !configured || dailyQuote.date === todayStr || quoteAttemptDate.current === todayStr) return;

    // Omit streaks that may reflect imported workouts or weight-based targets.
    const hasHealthData = data.workoutLogs.some((entry) => entry.source === 'appleHealth') ||
      data.weightLogs.some((entry) => entry.source === 'appleHealth') ||
      Object.values(data.targetSnapshots).some((snapshot) => snapshot.healthWeight);
    const streak = hasHealthData ? null : getDisciplineProgress(data, targets, todayStr).streak;
    const todayTrainingText = trainingToday.day?.parts.join(' · ') || '周期尚未开始';
    // Reserve today's cache entry before starting the request, including when the provider fails.
    quoteAttemptDate.current = todayStr;
    setData((previous) => ({
      ...previous,
      aiCache: { ...previous.aiCache, dailyQuote: { date: todayStr, text: '' } }
    }));
    fetchDailyQuote(aiConfig, {
      planName: settings.cycleName || '自律计划',
      currentDay: stats.elapsedDays,
      totalDays: stats.totalDays,
      goalLabel: targets.goalLabel,
      todayTrainingText,
      streakDays: streak
    }).then((text) => {
      if (toLocalDateStr() !== todayStr) return;
      setData((previous) => (previous.aiConfig === aiConfig && previous.aiCache.dailyQuote.date === todayStr) ? {
        ...previous,
        aiCache: { ...previous.aiCache, dailyQuote: { date: todayStr, text } }
      } : previous);
    }).catch(() => {});
  }, [activeTab, aiConfig, configured, dailyQuote.date, data, settings.cycleName, stats.elapsedDays, stats.totalDays, todayStr, trainingToday, targets, setData]);

  return {
    brief: visible ? {
      hasData: hasBriefData,
      text: cachedBrief,
      loading: briefLoading,
      failed: briefFailed,
      canRefresh: configured && hasBriefData,
      onRefresh: () => {
        refreshRequested.current = true;
        setRefreshCount((count) => count + 1);
      }
    } : null,
    quote: visible && dailyQuote.date === todayStr ? dailyQuote.text : ''
  };
}
