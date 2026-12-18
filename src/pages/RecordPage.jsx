import { useEffect, useMemo, useRef, useState } from 'react';
import { Droplets, Moon, Scale, Dumbbell, Footprints, Plus, Trash2, ChevronLeft, ChevronRight, Calendar, Star } from 'lucide-react';
import { INTENSITY_OPTIONS, MEAL_SECTIONS, SLEEP_TAG_OPTIONS, SLEEP_QUALITY_LABELS } from '../data/exercisePresets.js';
import { addDays, formatChineseHeaderDate, calcSleepMinutes, formatDurationShort, formatDurationCN } from '../utils/dateAndCalc.js';
import { haptic } from '../utils/haptics.js';
import { optionsForAmount, resizeMeal } from '../utils/mealAmounts.js';
import { WeightSparkline } from '../components/CommonUI.jsx';
import { AiDietEstimator } from '../components/AiDietEstimator.jsx';
import { MealTemplateSheet, MealTemplateStrip, SaveTemplateButton } from '../components/MealTemplates.jsx';
import { WheelPickerSheet } from '../components/WheelPickerSheet.jsx';
import { numberOptions, weightPicker, withCurrentOption } from '../utils/wheelOptions.js';

const padTime = (value) => String(value).padStart(2, '0');
const waterColumns = [{ id: 'ml', label: '毫升', options: numberOptions(50, 1500, (ml) => `${ml} ml`, 50) }];
const timeColumns = [
  { id: 'hour', label: '小时', options: numberOptions(0, 23, padTime) },
  { id: 'minute', label: '分钟', options: numberOptions(0, 55, padTime, 5) }
];
const napColumns = [{ id: 'duration', label: '时长', options: numberOptions(10, 180, (minutes) => `${minutes} 分钟`, 5) }];
const defaultMainSleep = { bedtime: '23:30', wakeTime: '07:00', quality: 4, tags: [] };
const defaultNap = { bedtime: '13:00', wakeTime: '13:30', quality: 4, tags: [] };

function wakeAfter(bedtime, duration) {
  const [hour, minute] = bedtime.split(':').map(Number);
  const end = (hour * 60 + minute + duration) % (24 * 60);
  return `${padTime(Math.floor(end / 60))}:${padTime(end % 60)}`;
}

const macroTiles = [
  { key: 'protein', label: '蛋白质', surface: 'bg-orange-50/80', text: 'text-orange-700', fill: 'bg-orange-400' },
  { key: 'carbs', label: '碳水', surface: 'bg-amber-50/80', text: 'text-amber-700', fill: 'bg-amber-400' },
  { key: 'fat', label: '脂肪', surface: 'bg-rose-50/80', text: 'text-rose-700', fill: 'bg-rose-400' }
];

function EditableLog({ editLabel, deleteLabel, onEdit, onDelete, children, className = '', dialog = true }) {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <button
        type="button" aria-label={editLabel} aria-haspopup={dialog ? 'dialog' : undefined}
        onClick={onEdit}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-lg text-left active:bg-slate-100"
      >
        {children}
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>
      <button
        type="button" aria-label={deleteLabel} onClick={onDelete}
        className="grid h-11 w-9 shrink-0 place-items-center rounded-lg text-slate-400 active:bg-rose-50 active:text-rose-500"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function RecordPickerField({ label, value, onClick }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-description={value}
      aria-haspopup="dialog"
      onClick={onClick}
      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-left transition active:scale-[0.98]"
    >
      <span className="min-w-0">
        {value && <span className="mb-0.5 block text-[11px] font-medium text-slate-500">{label}</span>}
        <span className="block text-sm font-bold text-slate-900 tabular-nums">{value ?? label}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
    </button>
  );
}

export function RecordPage({
  todayStr,
  selectedDate,
  onChangeDate,
  subTab,
  onChangeSubTab,
  data,
  aiConfig,
  onAddEstimatedMeals,
  onSaveTemplate,
  onUseTemplate,
  previousDayMeals,
  currentWeight,
  waterGoal,
  macroTargets,
  allFoods,
  onEditRecord,
  onDeleteRecord,
  onOpenFoodSheet,
  onCopyPreviousMeal,
  onAddWater,
  onOpenWorkoutSheet,
  onSaveSleep,
  onSaveWeight
}) {
  const [picker, setPicker] = useState(null);
  const [templateDraft, setTemplateDraft] = useState(null);
  const isToday = selectedDate === todayStr;

  const dayMeals = useMemo(() => data.mealLogs.filter((m) => m.date === selectedDate), [data.mealLogs, selectedDate]);
  const dayWater = useMemo(() => data.waterLogs.filter((w) => w.date === selectedDate), [data.waterLogs, selectedDate]);
  const dayWorkouts = useMemo(
    () => data.workoutLogs.filter((w) => w.date === selectedDate),
    [data.workoutLogs, selectedDate]
  );
  const daySleeps = useMemo(() => data.sleepLogs.filter((s) => s.date === selectedDate), [data.sleepLogs, selectedDate]);

  // 饮食汇总
  const mealSummary = useMemo(
    () =>
      dayMeals.reduce(
        (acc, m) => ({
          kcal: acc.kcal + m.calories,
          protein: acc.protein + (m.protein || 0),
          carbs: acc.carbs + (m.carbs || 0),
          fat: acc.fat + (m.fat || 0)
        }),
        { kcal: 0, protein: 0, carbs: 0, fat: 0 }
      ),
    [dayMeals]
  );

  const totalWaterMl = dayWater.reduce((s, w) => s + w.ml, 0);
  const waterPct = Math.min(100, Math.round((totalWaterMl / Math.max(1, waterGoal)) * 100));

  const editMeal = (meal) => setPicker({
    title: '编辑食物克数',
    subtitle: meal.name,
    initialValues: { grams: meal.grams },
    columns: [{ id: 'grams', label: '克数', options: optionsForAmount('grams', meal.grams) }],
    onConfirm: ({ grams }) => {
      const food = allFoods.find((item) => item.id === meal.foodId);
      onEditRecord('mealLogs', resizeMeal(meal, grams, food));
    }
  });

  const openWaterPicker = (entry) => setPicker({
    title: entry ? '编辑饮水量' : '自定义饮水',
    initialValues: { ml: entry?.ml ?? 250 },
    columns: entry ? [{ ...waterColumns[0], options: withCurrentOption(waterColumns[0].options, entry.ml, 'ml') }] : waterColumns,
    onConfirm: ({ ml }) => {
      if (!entry) return onAddWater(ml, '自定义饮水');
      const label = entry.label.startsWith('快捷饮水 +') ? `快捷饮水 +${ml}ml` : entry.label;
      onEditRecord('waterLogs', { ...entry, ml, label });
    }
  });

  // 训练汇总
  const totalWorkoutMin = dayWorkouts.reduce((s, w) => s + w.durationMin, 0);
  const totalWorkoutKcal = dayWorkouts.reduce((s, w) => s + w.caloriesBurned, 0);

  // 睡眠表单状态
  const sleepForm = useRef(null);
  const [isNap, setIsNap] = useState(false);
  const [mainDraft, setMainDraft] = useState(null);
  const [napDraft, setNapDraft] = useState(null);
  const draft = isNap ? napDraft : mainDraft;
  const setDraft = isNap ? setNapDraft : setMainDraft;
  const mainSleep = daySleeps.find((entry) => !entry.isNap);
  const sleep = draft ?? (isNap ? defaultNap : mainSleep ?? defaultMainSleep);
  const { bedtime, wakeTime, quality: sleepQuality, tags: sleepTags } = sleep;
  const imported = sleep.source === 'appleHealth' && daySleeps.find((entry) => entry.id === sleep.id);
  const unchangedTimes = imported && bedtime === imported.bedtime && wakeTime === imported.wakeTime;
  const previewSleepMin = unchangedTimes ? imported.durationMin : calcSleepMinutes(bedtime, wakeTime);
  const invalidNap = isNap && !unchangedTimes && (previewSleepMin < 10 || previewSleepMin > 180);

  useEffect(() => {
    setIsNap(false);
    setMainDraft(null);
    setNapDraft(null);
    setPicker(null);
  }, [selectedDate]);

  function editSleep(entry) {
    setIsNap(entry.isNap);
    if (entry.isNap) setNapDraft(entry);
    else setMainDraft(entry);
    sleepForm.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function deleteSleep(entry) {
    if (mainDraft?.id === entry.id) setMainDraft(null);
    if (napDraft?.id === entry.id) setNapDraft(null);
    onDeleteRecord('sleepLogs', entry.id);
  }

  function saveSleep() {
    onSaveSleep({ ...sleep, date: selectedDate, durationMin: previewSleepMin, isNap });
    setDraft(null);
  }

  const toggleSleepTag = (tag) => {
    const tags = sleepTags.includes(tag) ? sleepTags.filter((t) => t !== tag) : [...sleepTags, tag];
    setDraft({ ...sleep, tags });
    void haptic.tap();
  };

  const chooseSleepMode = (nap) => {
    if (nap === isNap) return;
    setIsNap(nap);
    void haptic.tap();
  };

  const openTimePicker = (title, field) => {
    const time = sleep[field];
    const [hour, minute] = time.split(':').map(Number);
    setPicker({
      title,
      initialValues: { hour, minute },
      columns: minute % 5 === 0 ? timeColumns : [
        timeColumns[0], { ...timeColumns[1], options: numberOptions(0, 59, padTime) }
      ],
      onConfirm: ({ hour, minute }) => {
        const value = `${padTime(hour)}:${padTime(minute)}`;
        const next = { ...sleep, [field]: value };
        if (isNap && field === 'bedtime') next.wakeTime = wakeAfter(value, previewSleepMin);
        setDraft(next);
      }
    });
  };

  const openNapDurationPicker = () => setPicker({
    title: '午睡时长',
    initialValues: { duration: previewSleepMin },
    columns: [{ ...napColumns[0], options: withCurrentOption(napColumns[0].options, previewSleepMin, '分钟') }],
    onConfirm: ({ duration }) => setDraft({ ...sleep, wakeTime: wakeAfter(bedtime, duration) })
  });

  const dayWeight = data.weightLogs.find((log) => log.date === selectedDate);
  const weightValue = dayWeight?.weightKg ?? currentWeight;
  const [weightTag, setWeightTag] = useState('晨起空腹');

  useEffect(() => {
    setWeightTag(dayWeight?.tag || '晨起空腹');
  }, [selectedDate, dayWeight]);

  const openWeightPicker = () => setPicker({
    title: '记录体重',
    ...weightPicker(weightValue, (weight) => onSaveWeight(weight, weightTag), { min: 30, max: 150.9 })
  });

  const editWeight = (log) => setPicker({
    title: '编辑体重',
    subtitle: log.date,
    ...weightPicker(log.weightKg, (weightKg) => onEditRecord('weightLogs', { ...log, weightKg }))
  });

  return (
    <div className="px-4 pt-2 pb-6 space-y-3.5">
      {/* 顶部粘性日期切换器 + 4-Segment 胶囊 */}
      <div className="sticky top-0 z-20 -mx-4 px-4 pt-2 pb-3 bg-[#F7F8FA]/95 backdrop-blur-md space-y-2.5">
        <div className="flex items-center justify-between bg-white rounded-2xl px-2 py-1.5 border border-slate-100 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <button
            onClick={() => onChangeDate(addDays(selectedDate, -1))}
            className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600 active:scale-90 transition"
            aria-label="前一天"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-[13px] font-bold text-slate-800 tabular-nums">
              {isToday ? `今天 · ${formatChineseHeaderDate(selectedDate)}` : formatChineseHeaderDate(selectedDate)}
            </span>
            {!isToday && (
              <button
                onClick={() => onChangeDate(todayStr)}
                className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white active:scale-95 transition"
              >
                今天
              </button>
            )}
          </div>

          <button
            onClick={() => onChangeDate(addDays(selectedDate, 1))}
            className="w-8 h-8 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-600 active:scale-90 transition"
            aria-label="后一天"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 bg-slate-200/75 p-1 rounded-2xl">
          {[
            { id: 'meals', label: '饮食' },
            { id: 'water', label: '饮水' },
            { id: 'workout', label: '训练' },
            { id: 'sleepWeight', label: '睡眠/体重' }
          ].map((seg) => (
            <button
              key={seg.id}
              onClick={() => {
                if (subTab === seg.id) return;
                onChangeSubTab(seg.id);
                void haptic.tap();
              }}
              className={`py-1.5 rounded-xl text-[12px] font-semibold transition-all ${
                subTab === seg.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {seg.label}
            </button>
          ))}
        </div>
      </div>

      {/* ================== 1. 饮食 ================== */}
      {subTab === 'meals' && (
        <div className="space-y-3">
          {/* 当日摄入与营养素汇总 */}
          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_3px_14px_rgba(15,23,42,0.03)]">
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium text-slate-400">当日饮食总摄入</p>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-[26px] font-extrabold text-slate-900 tabular-nums leading-none">
                    {mealSummary.kcal}
                  </span>
                  <span className="text-xs font-medium text-slate-400">kcal</span>
                </div>
              </div>
              <p className="text-[10px] font-medium text-slate-500">已摄入 / 每日参考</p>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-1.5" aria-label="三大营养素已摄入量与每日参考值">
              {macroTiles.map(({ key, label, surface, text, fill }) => {
                const consumed = mealSummary[key];
                const reference = macroTargets[key];
                const progress = reference > 0 ? Math.min(100, Math.max(0, consumed / reference * 100)) : 0;

                return (
                  <div key={key} className={`min-w-0 rounded-xl px-2 py-2 ${surface}`}>
                    <dt className={`text-[10px] font-medium ${text}`}>{label}</dt>
                    <dd className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                      <strong className="font-bold text-slate-900">{Number(consumed.toFixed(1))}</strong> / {reference} g
                    </dd>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/80" aria-hidden="true">
                      <div className={`h-full rounded-full ${fill}`} style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                );
              })}
            </dl>
          </div>

          {aiConfig?.enabled && (
            <AiDietEstimator
              aiConfig={aiConfig} onAddEstimatedMeals={onAddEstimatedMeals}
              onSaveTemplate={(mealType, items) => setTemplateDraft({ mealType, items })}
            />
          )}
          <MealTemplateStrip templates={data.mealTemplates} onOpen={setTemplateDraft} onUse={onUseTemplate} />

          {/* 早餐 / 午餐 / 晚餐 / 加餐 */}
          {MEAL_SECTIONS.map((sec) => {
            const items = dayMeals.filter((m) => m.mealType === sec.key);
            const secKcal = items.reduce((s, i) => s + i.calories, 0);
            const hasPreviousMeal = previousDayMeals.some((meal) => meal.mealType === sec.key);
            return (
              <div
                key={sec.key}
                className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-8 h-8 shrink-0 rounded-xl bg-orange-50 flex items-center justify-center text-base">
                      {sec.emoji}
                    </span>
                    <div>
                      <h3 className="text-[14px] font-bold text-slate-900">{sec.label}</h3>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {items.length > 0 ? `小计 ${secKcal} kcal` : sec.hint}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {hasPreviousMeal && (
                      <button
                        type="button"
                        aria-label={`复制昨日${sec.label}`}
                        onClick={() => onCopyPreviousMeal(sec.key)}
                        className="rounded-full bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition active:scale-95"
                      >
                        同昨日
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenFoodSheet(sec.key)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-orange-50 hover:bg-orange-100 text-orange-600 text-[12px] font-bold active:scale-95 transition"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      添加食物
                    </button>
                  </div>
                </div>

                {items.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 divide-y divide-slate-50">
                    {items.map((item) => (
                      <EditableLog
                        key={item.id} editLabel={`编辑${item.name}克数`} deleteLabel={`删除${item.name}`}
                        onEdit={() => editMeal(item)} onDelete={() => onDeleteRecord('mealLogs', item.id)}
                        className="py-1 first:pt-0 last:pb-0"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold text-slate-800 truncate">{item.name}</span>
                          <span className="block text-[11px] text-slate-400 tabular-nums">
                            {item.portionText || `${item.grams}g`} · 蛋{item.protein}g 碳{item.carbs}g
                          </span>
                        </span>
                        <span className="shrink-0 text-[13px] font-bold text-slate-900 tabular-nums">
                          {item.calories}
                          <span className="text-[10px] font-normal text-slate-400 ml-0.5">kcal</span>
                        </span>
                      </EditableLog>
                    ))}
                    <div className="flex justify-end pt-1.5">
                      <SaveTemplateButton label={sec.label} onClick={() => setTemplateDraft({ mealType: sec.key, items })} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ================== 2. 饮水 ================== */}
      {subTab === 'water' && (
        <div className="space-y-3.5">
          <div className="rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white p-5 shadow-[0_10px_28px_-10px_rgba(14,165,233,0.45)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Droplets className="w-5 h-5 text-sky-100" />
                <span className="text-[13px] font-semibold text-sky-50">当日饮水进度</span>
              </div>
              <span className="text-[12px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full tabular-nums">
                {waterPct}%
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[38px] font-extrabold tracking-tight leading-none tabular-nums">
                {totalWaterMl}
              </span>
              <span className="text-sm font-medium text-sky-100 tabular-nums">/ {waterGoal} ml</span>
            </div>

            <div className="mt-4 w-full h-2.5 rounded-full bg-black/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-all duration-500"
                style={{ width: `${Math.max(waterPct, totalWaterMl > 0 ? 4 : 0)}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] space-y-3">
            <h3 className="text-[13px] font-bold text-slate-800">一键快捷补水</h3>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { ml: 150, label: '小杯温水', sub: '+150ml' },
                { ml: 250, label: '标准一杯', sub: '+250ml' },
                { ml: 330, label: '罐装 / 小瓶', sub: '+330ml' },
                { ml: 500, label: '运动水壶', sub: '+500ml' }
              ].map((btn) => (
                <button
                  key={btn.ml}
                  onClick={() => onAddWater(btn.ml, btn.label)}
                  className="flex items-center justify-between p-3 rounded-2xl bg-sky-50/75 hover:bg-sky-100/70 border border-sky-100 active:scale-[0.97] transition"
                >
                  <div className="text-left">
                    <p className="text-[14px] font-extrabold text-sky-700 tabular-nums">{btn.sub}</p>
                    <p className="text-[11px] text-sky-600/75 mt-0.5">{btn.label}</p>
                  </div>
                  <div className="w-7 h-7 rounded-full bg-white text-sky-500 flex items-center justify-center shadow-sm">
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </div>
                </button>
              ))}
            </div>

            <RecordPickerField label="自定义饮水" onClick={() => openWaterPicker()} />
          </div>

          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)]">
            <h3 className="text-[13px] font-bold text-slate-800 mb-2">饮水流水 ({dayWater.length})</h3>
            {dayWater.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-5">当天暂无饮水记录</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {dayWater.map((item) => (
                  <EditableLog
                    key={item.id} editLabel="编辑饮水量" deleteLabel="删除饮水记录"
                    onEdit={() => openWaterPicker(item)} onDelete={() => onDeleteRecord('waterLogs', item.id)}
                  >
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums w-10">{item.time}</span>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-sky-400" />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-700">{item.label}</span>
                    <span className="shrink-0 text-[13px] font-bold text-sky-600 tabular-nums">+{item.ml} ml</span>
                  </EditableLog>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================== 3. 训练 ================== */}
      {subTab === 'workout' && (
        <div className="space-y-3.5">
          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] grid grid-cols-2 divide-x divide-slate-100">
            <div className="pr-3">
              <p className="text-[11px] text-slate-400 font-medium">当日训练总时长</p>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="text-[28px] font-extrabold text-slate-900 tabular-nums leading-none">
                  {totalWorkoutMin}
                </span>
                <span className="text-xs text-slate-400">分钟</span>
              </div>
            </div>
            <div className="pl-4">
              <p className="text-[11px] text-slate-400 font-medium">
                {dayWorkouts.some((w) => w.energyMissing) ? '训练消耗（仅已知）' : '训练总消耗'}
              </p>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="text-[28px] font-extrabold text-emerald-600 tabular-nums leading-none">
                  {totalWorkoutKcal}
                </span>
                <span className="text-xs text-slate-400">kcal</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => onOpenWorkoutSheet('cardio')}
              className="rounded-2xl bg-emerald-50/90 hover:bg-emerald-100/80 border border-emerald-200/60 p-4 text-left active:scale-[0.97] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-sm shadow-emerald-200 mb-2.5">
                <Footprints className="w-4 h-4" />
              </div>
              <p className="text-[14px] font-bold text-slate-900">+ 有氧训练</p>
              <p className="text-[11px] text-emerald-700/80 mt-0.5">跑步 / 爬坡 / 跳绳 / 游泳</p>
            </button>

            <button
              onClick={() => onOpenWorkoutSheet('anaerobic')}
              className="rounded-2xl bg-teal-50/85 hover:bg-teal-100/75 border border-teal-200/60 p-4 text-left active:scale-[0.97] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-sm shadow-teal-200 mb-2.5">
                <Dumbbell className="w-4 h-4" />
              </div>
              <p className="text-[14px] font-bold text-slate-900">+ 无氧训练</p>
              <p className="text-[11px] text-teal-700/80 mt-0.5">器械 / 臀腿 / 上肢 / 普拉提</p>
            </button>
          </div>

          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)]">
            <h3 className="text-[13px] font-bold text-slate-800 mb-2.5">当日训练记录 ({dayWorkouts.length})</h3>
            {dayWorkouts.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                暂无训练记录，添加后将自动计入概况页的净热量扣减
              </p>
            ) : (
              <div className="space-y-2.5">
                {dayWorkouts.map((w) => {
                  const isCardio = w.category === 'cardio';
                  const intLabel = INTENSITY_OPTIONS.find((o) => o.key === w.intensity)?.label || '中强度';
                  return (
                    <EditableLog
                      key={w.id}
                      editLabel={`编辑${w.name}训练记录`} deleteLabel={`删除${w.name}训练记录`}
                      onEdit={() => onOpenWorkoutSheet(w.category, w)}
                      onDelete={() => onDeleteRecord('workoutLogs', w.id)}
                      className="py-1.5 pl-2.5 pr-1 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <span
                        className={`text-[10px] font-bold px-2 py-1 rounded-lg shrink-0 ${
                          isCardio ? 'bg-emerald-100 text-emerald-700' : 'bg-teal-100 text-teal-700'
                        }`}
                      >
                        {isCardio ? '有氧' : '无氧'}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-bold text-slate-900 truncate">{w.name}</span>
                        <span className="block text-[11px] text-slate-400 tabular-nums">
                          {w.durationMin}分钟 · {w.source === 'appleHealth' ? 'Apple 健康' : `${intLabel} · MET ${w.met}`}
                        </span>
                      </span>
                      {w.energyMissing ? <span className="text-[11px] text-slate-500">热量未知</span> : (
                        <span className="shrink-0 text-[14px] font-extrabold text-emerald-600 tabular-nums">
                          -{w.caloriesBurned}
                          <span className="text-[10px] font-normal text-slate-400 ml-0.5">kcal</span>
                        </span>
                      )}
                    </EditableLog>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================== 4. 睡眠 / 体重 ================== */}
      {subTab === 'sleepWeight' && (
        <div className="space-y-4">
          {/* 睡眠记录卡片 */}
          <div ref={sleepForm} className="scroll-mt-28 rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-500 flex items-center justify-center">
                  <Moon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-slate-900">睡眠记录</h3>
                  <p className="text-[10px] text-slate-400">支持跨午夜自动计算总时长</p>
                </div>
              </div>
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-semibold">
                <button
                  type="button"
                  aria-pressed={!isNap}
                  onClick={() => chooseSleepMode(false)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    !isNap ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  主睡眠
                </button>
                <button
                  type="button"
                  aria-pressed={isNap}
                  onClick={() => chooseSleepMode(true)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    isNap ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  午睡
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <RecordPickerField label="入睡时间" value={bedtime} onClick={() => openTimePicker('入睡时间', 'bedtime')} />
              <RecordPickerField label="起床时间" value={wakeTime} onClick={() => openTimePicker('起床时间', 'wakeTime')} />
            </div>

            {isNap ? (
              <div className="space-y-1.5">
                <RecordPickerField label="午睡时长" value={formatDurationCN(previewSleepMin)} onClick={openNapDurationPicker} />
                {invalidNap && <p className="text-xs text-rose-600" role="alert">请选择 10 至 180 分钟的午睡时长</p>}
              </div>
            ) : (
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-indigo-50/70">
                <span className="text-[12px] text-indigo-700 font-medium">预计睡眠时长</span>
                <span className="text-[15px] font-extrabold text-indigo-700 tabular-nums">
                  {formatDurationCN(previewSleepMin)}
                </span>
              </div>
            )}

            {/* 1-5 星质量评分 */}
            <div className="flex items-center justify-between bg-slate-50 rounded-xl px-3.5 py-2.5">
              <span className="text-[12px] font-semibold text-slate-600">睡眠质量</span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    onClick={() => {
                      if (sleepQuality === star) return;
                      setDraft({ ...sleep, quality: star });
                      void haptic.tap();
                    }}
                    className="p-0.5 active:scale-90 transition"
                    aria-label={`${star}星`}
                  >
                    <Star
                      className={`w-5 h-5 transition ${
                        star <= sleepQuality ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-[11px] font-bold text-indigo-600 ml-1 w-7 text-right">
                  {SLEEP_QUALITY_LABELS[sleepQuality]}
                </span>
              </div>
            </div>

            {/* 睡眠状态标签多选 */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-400">睡眠标签（可多选）</span>
              <div className="flex flex-wrap gap-1.5">
                {SLEEP_TAG_OPTIONS.map((tag) => {
                  const selected = sleepTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      onClick={() => toggleSleepTag(tag)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition active:scale-95 ${
                        selected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-2">
              {draft?.id && (
                <button type="button" onClick={() => setDraft(null)} className="rounded-xl bg-slate-100 px-5 py-3 text-[13px] font-semibold text-slate-600">
                  取消
                </button>
              )}
              <button
                type="button" onClick={saveSleep} disabled={invalidNap || !previewSleepMin}
                className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-bold shadow-sm transition active:scale-[0.98] disabled:opacity-40"
              >
                {draft?.id ? '保存修改' : '保存睡眠记录'}
              </button>
            </div>

            {daySleeps.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                {daySleeps.map((s) => (
                  <EditableLog
                    key={s.id} dialog={false}
                    editLabel={`编辑${s.isNap ? '午睡' : '主睡眠'} ${s.bedtime}`}
                    deleteLabel={`删除${s.isNap ? '午睡' : '主睡眠'} ${s.bedtime}`}
                    onEdit={() => editSleep(s)} onDelete={() => deleteSleep(s)}
                    className="rounded-xl bg-slate-50 py-2 pl-2.5 pr-1"
                  >
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                          {s.isNap ? '午睡' : '主睡眠'}
                        </span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          {s.bedtime} → {s.wakeTime} ({formatDurationShort(s.durationMin)})
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                        <span className="font-semibold text-amber-500">{'★'.repeat(s.quality)}</span>
                        <span className="mr-auto text-slate-400">{SLEEP_QUALITY_LABELS[s.quality]}{s.source === 'appleHealth' && ' · Apple 健康'}</span>
                        {(s.tags || []).map((t) => (
                          <span key={t} className="px-1.5 py-0.5 rounded bg-white text-indigo-600 border border-indigo-100">
                            {t}
                          </span>
                        ))}
                      </span>
                    </span>
                  </EditableLog>
                ))}
              </div>
            )}
          </div>

          {/* 体重记录与趋势曲线卡片 */}
          <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)] space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-500 flex items-center justify-center">
                  <Scale className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-slate-900">体重记录与趋势</h3>
                  <p className="text-[10px] text-slate-400">精确至 0.1kg · 同步用于运动 MET 计算</p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full tabular-nums">
                目标 {data.settings.targetWeightKg.toFixed(1)}kg
              </span>
            </div>

            <RecordPickerField label="记录体重" value={`${weightValue.toFixed(1)} kg`} onClick={openWeightPicker} />

            <div className="flex gap-2">
              {['晨起空腹', '运动后', '睡前'].map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={weightTag === t}
                  onClick={() => {
                    if (weightTag === t) return;
                    setWeightTag(t);
                    void haptic.tap();
                  }}
                  className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                    weightTag === t
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                      : 'bg-white border-slate-200/80 text-slate-500'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="pt-1">
              <WeightSparkline logs={data.weightLogs} targetWeight={data.settings.targetWeightKg} />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-1">
              {[...data.weightLogs]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 6)
                .map((w) => (
                  <EditableLog
                    key={w.id} editLabel={`编辑${w.date}体重`} deleteLabel={`删除${w.date}体重`}
                    onEdit={() => editWeight(w)} onDelete={() => onDeleteRecord('weightLogs', w.id)}
                    className="text-xs"
                  >
                    <span className="font-semibold text-slate-500 tabular-nums">{w.date}</span>
                    <span className="mr-auto truncate text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{w.tag}</span>
                    <span className="shrink-0 text-[13px] font-bold text-slate-900 tabular-nums">
                      {w.weightKg.toFixed(1)} kg
                    </span>
                  </EditableLog>
                ))}
            </div>
          </div>
        </div>
      )}

      {templateDraft && (
        <MealTemplateSheet
          initial={templateDraft}
          templates={data.mealTemplates}
          allFoods={allFoods}
          dateLabel={isToday ? '今日' : selectedDate.slice(5) + ' '}
          onClose={() => setTemplateDraft(null)}
          onUse={onUseTemplate}
          onSave={onSaveTemplate}
          onDelete={() => onDeleteRecord('mealTemplates', templateDraft.id)}
        />
      )}
      {picker && (
        <WheelPickerSheet
          open
          title={picker.title}
          subtitle={picker.subtitle}
          initialValues={picker.initialValues}
          columns={picker.columns}
          onClose={() => setPicker(null)}
          onConfirm={(values) => {
            picker.onConfirm(values);
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}
