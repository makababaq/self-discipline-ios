import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Check, ChevronRight, FileUp, HeartPulse, LoaderCircle } from 'lucide-react';
import { BottomSheet } from './CommonUI.jsx';
import { healthWindow, planHealthImport } from '../utils/appleHealth.js';
import { formatDurationCN } from '../utils/dateAndCalc.js';
import { haptic } from '../utils/haptics.js';

const AppleHealth = registerPlugin('AppleHealth');
const nativeIOS = Capacitor.getPlatform() === 'ios';
const types = { weight: '体重', sleep: '睡眠', workout: '训练' };
const pill = 'flex-1 rounded-full py-2 text-xs font-semibold bg-slate-100 text-slate-500 aria-pressed:bg-slate-900 aria-pressed:text-white';
const primary = 'w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-40 transition';
const fileError = '无法解析这个文件。请选择「健康」导出的原始 ZIP，或解压后选择 export.xml 或导出.xml。';

function describe({ kind, log }) {
  if (kind === 'weight') return `体重 · ${log.weightKg.toFixed(1)} kg`;
  if (kind === 'sleep') return `${log.isNap ? '午睡' : '主睡眠'} · ${formatDurationCN(log.durationMin)}`;
  const kcal = log.energyMissing ? '热量未知' : `${log.caloriesBurned} kcal`;
  return `${log.name} · ${log.durationMin} 分钟 · ${kcal}`;
}

function HealthPreview({ plan, onReset, onConfirm }) {
  const { rows, skipped } = plan;
  const [selected, setSelected] = useState(() => new Set(rows.map(({ log }) => log.id)));
  const all = selected.size === rows.length;
  const toggle = (id) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    void haptic.tap();
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
        <span>可导入 {rows.length} 条{skipped > 0 && ` · 已跳过 ${skipped} 条重复或冲突记录`}</span>
        <button type="button" className="shrink-0 py-1 text-emerald-700"
          onClick={() => setSelected(new Set(all ? [] : rows.map(({ log }) => log.id)))}>
          {all ? '取消全选' : '全选'}
        </button>
      </div>
      <div className="max-h-[42vh] overflow-y-auto overscroll-contain divide-y divide-slate-100">
        {rows.map((row) => {
          const { id, date, time, bedtime, wakeTime } = row.log;
          const checked = selected.has(id);
          return (
            <button type="button" key={id} aria-pressed={checked} onClick={() => toggle(id)}
              className="w-full flex items-center gap-3 py-2.5 text-left">
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${checked ? 'bg-emerald-600 border-emerald-600' : 'border-slate-300'}`}>
                {checked && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
              </span>
              <span className="tabular-nums">
                <span className="block text-[13px] font-semibold text-slate-800">{describe(row)}</span>
                <span className="text-[11px] text-slate-500">{date} · {time ?? `${bedtime} 至 ${wakeTime} 醒来`}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500 leading-relaxed">
        每天取最后一次体重。睡眠按醒来日归档，扣除清醒时间。热量未知的训练只记时长，可稍后补填。
      </p>
      <button className={primary} type="button" disabled={!selected.size}
        onClick={() => onConfirm(rows.filter(({ log }) => selected.has(log.id)))}>
        确认导入 {selected.size} 条
      </button>
      <button type="button" className="w-full py-1 text-xs text-slate-500" onClick={onReset}>重新选择</button>
    </div>
  );
}

function HealthImport({ data, onClose, onConfirm }) {
  const [days, setDays] = useState(7);
  const [kinds, setKinds] = useState(Object.keys(types));
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef(null);
  const worker = useRef(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      worker.current?.terminate();
    };
  }, []);

  function preview(samples, range, native) {
    const result = planHealthImport(samples, data, range);
    setBusy('');
    if (result.rows.length) setPlan(result);
    else if (result.skipped) setMessage(`没有新增记录，已跳过 ${result.skipped} 条重复或冲突记录。`);
    else setMessage(native
      ? '没有读到可导入的记录。请检查日期范围和「健康」中的读取权限，也可以从文件导入。'
      : '所选日期内没有可导入的记录。可扩大日期范围，或检查文件中是否有对应数据。');
  }

  async function readNative() {
    const range = healthWindow(days, kinds);
    setMessage('');
    setBusy('正在请求读取 Apple 健康…');
    try {
      const { samples } = await AppleHealth.read({
        start: range.start, sleepStart: range.sleepStart, end: range.end,
        weight: kinds.includes('weight'), sleep: kinds.includes('sleep'), workout: kinds.includes('workout')
      });
      if (active.current) preview(samples, range, true);
    } catch {
      if (!active.current) return;
      setBusy('');
      setMessage('暂时无法读取。请解锁手机并检查权限。若 LiveContainer 的签名不支持健康读取，可直接从文件导入。');
    }
  }

  async function openFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const range = healthWindow(days, kinds);
    setMessage('');
    setBusy('正在本机解析…');
    const stop = () => {
      worker.current?.terminate();
      worker.current = null;
    };
    const fail = () => {
      stop();
      setBusy('');
      setMessage(fileError);
    };
    try {
      // Use a bundled blob worker so WebKit need not load a worker from a custom URL scheme.
      const { default: HealthWorker } = await import('../services/appleHealth.worker.js?worker&inline');
      if (!active.current) return;
      const task = new HealthWorker();
      worker.current = task;
      task.onmessage = ({ data: result }) => {
        if (result.error) fail();
        else if (result.samples) {
          stop();
          preview(result.samples, range, false);
        } else setBusy(`正在本机解析… ${result.progress}%`);
      };
      task.onerror = fail;
      task.onmessageerror = fail;
      task.postMessage({ file, range });
    } catch {
      fail();
    }
  }

  return (
    <BottomSheet open onClose={onClose} title={plan ? '预览健康记录' : '导入 Apple 健康'}
      subtitle="仅添加所选记录，保留已有数据">
      {busy ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" />{busy}
        </div>
      ) : plan ? (
        <HealthPreview plan={plan} onConfirm={onConfirm} onReset={() => setPlan(null)} />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">导入项目 · 可多选</p>
            <div className="flex gap-2">
              {Object.entries(types).map(([key, name]) => (
                <button key={key} type="button" className={pill} aria-pressed={kinds.includes(key)}
                  onClick={() => {
                    setKinds(kinds.includes(key) ? kinds.filter((k) => k !== key) : [...kinds, key]);
                    setMessage('');
                    void haptic.tap();
                  }}>{name}</button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">日期范围</p>
            <div className="flex gap-2">
              {[1, 7, 30, 90].map((n) => (
                <button key={n} type="button" className={pill} aria-pressed={days === n}
                  onClick={() => { setDays(n); setMessage(''); void haptic.tap(); }}>
                  {n === 1 ? '今天' : `近 ${n} 天`}
                </button>
              ))}
            </div>
          </div>
          {message && <p role="status" className="bg-amber-50 p-3 rounded-xl text-xs text-amber-800 leading-relaxed">{message}</p>}
          {nativeIOS && (
            <div className="space-y-2">
              <p className="text-[11px] leading-relaxed text-slate-500">
                仅申请读取所选项目，训练含活动能量。LiveContainer 内的应用可能共享权限，请只在可信环境中授权。
              </p>
              <button type="button" className={primary} disabled={!kinds.length} onClick={readNative}>授权并读取</button>
            </div>
          )}
          <div className="space-y-2">
            <button type="button" disabled={!kinds.length} onClick={() => input.current.click()}
              className="w-full flex items-center justify-center gap-2 bg-emerald-50 text-emerald-800 font-bold rounded-xl py-3 text-sm disabled:opacity-40">
              <FileUp className="w-4 h-4" />从文件导入 ZIP / XML
            </button>
            <input ref={input} hidden type="file" accept=".zip,.xml,application/zip,application/xml,text/xml" onChange={openFile} />
            <p className="text-[11px] leading-relaxed text-slate-500">
              在 iPhone「健康 → 摘要 → 头像」中选择「导出所有健康数据」，存到「我的 iPhone」，再选择原始 ZIP。文件在本机解析，无需健康授权。
            </p>
          </div>
          <p className="border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">
            导入记录随日记一起备份，不发送给 AI 服务。原始导出文件包含其他健康信息，请妥善保管。
          </p>
        </div>
      )}
    </BottomSheet>
  );
}

export function AppleHealthCard({ data, onImport }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); void haptic.tap(); }}
        className="w-full flex items-center justify-between gap-2 text-left rounded-2xl bg-white border border-slate-100 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.025)]">
        <span>
          <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-rose-500" />Apple 健康
          </span>
          <span className="block text-[11px] text-slate-500 mt-1">单向导入体重、睡眠与训练</span>
        </span>
        <span className="flex items-center gap-1 text-xs text-emerald-700 font-semibold">
          导入<ChevronRight className="w-4 h-4" />
        </span>
      </button>
      {open && <HealthImport data={data} onClose={() => setOpen(false)}
        onConfirm={(rows) => { onImport(rows); setOpen(false); }} />}
    </>
  );
}
