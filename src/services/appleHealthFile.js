import { BlobReader, ZipReader } from '@zip.js/zip.js';
import { SaxesParser } from 'saxes';
import { inHealthWindow } from '../utils/appleHealth.js';

const weightScales = new Map([['kg', 1], ['g', 0.001], ['lb', 0.45359237], ['lbs', 0.45359237]]);

// Preserve the export's explicit UTC offset before grouping by the phone's local date.
const timestamp = (text = '') => Date.parse(text.replace(
  /^(\d{4}-\d{2}-\d{2}) (\d\d:\d\d:\d\d(?:\.\d+)?) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'
));

function energy(value, unit) {
  if (!value || !Number.isFinite(Number(value))) return undefined;
  if (unit === 'kcal' || unit === 'Cal') return Number(value);
  if (unit === 'kJ') return Number(value) / 4.184;
}

function makeParser(range, samples) {
  const parser = new SaxesParser({ position: false });
  let root = false;
  let workout;
  const add = (sample) => {
    if (!inHealthWindow(sample, range)) return;
    if (samples.length >= 100000) throw new Error('Sample limit');
    samples.push(sample);
  };

  parser.on('opentag', ({ name, attributes: a }) => {
    if (!root) {
      if (name !== 'HealthData') throw new Error('Expected Apple Health export');
      root = true;
    }
    if (name === 'Record') {
      if (a.type === 'HKQuantityTypeIdentifierBodyMass' && range.kinds.includes('weight')) {
        add({ kind: 'weight', start: timestamp(a.startDate), kg: Number(a.value) * weightScales.get(a.unit) });
      } else if (a.type === 'HKCategoryTypeIdentifierSleepAnalysis' && range.kinds.includes('sleep')) {
        const state = (a.value || '').replace(/^HKCategoryValueSleepAnalysis/, '');
        if (!/^(Awake|Asleep(?:Unspecified|Core|REM|Deep)?)$/.test(state)) return;
        add({ kind: 'sleep', start: timestamp(a.startDate), end: timestamp(a.endDate),
          state: state === 'Awake' ? 'awake' : 'asleep' });
      }
    } else if (name === 'Workout' && range.kinds.includes('workout')) {
      const duration = Number(a.duration);
      workout = {
        kind: 'workout', activity: (a.workoutActivityType || '').replace(/^HKWorkoutActivityType/, ''),
        start: timestamp(a.startDate), end: timestamp(a.endDate),
        minutes: a.durationUnit === 'min' ? duration : a.durationUnit === 's' ? duration / 60 : undefined,
        kcal: energy(a.totalEnergyBurned, a.totalEnergyBurnedUnit)
      };
    } else if (name === 'WorkoutStatistics' && workout && a.type === 'HKQuantityTypeIdentifierActiveEnergyBurned') {
      workout.kcal = energy(a.sum, a.unit) ?? workout.kcal;
    }
  });
  parser.on('closetag', ({ name }) => {
    if (name === 'Workout' && workout) {
      add(workout);
      workout = undefined;
    }
  });
  return parser;
}

function findExport(entries) {
  const xml = entries.filter((entry) => !entry.directory && /\.xml$/i.test(entry.filename)
    && !/(^|\/)(__MACOSX\/|\.|export_cda\.xml$)/i.test(entry.filename));
  const main = xml.find((entry) => /(^|\/)(export|导出|匯出|輸出)\.xml$/i.test(entry.filename));
  if (main) return main;
  if (xml.length === 1) return xml[0];
  throw new Error('No main health XML');
}

// The full archive can contain years of unrelated data. Never load the entire XML or
// extract attachments, routes, ECGs, or the clinical document to disk.
export async function readHealthFile(file, range, onProgress = () => {}) {
  const samples = [];
  const parser = makeParser(range, samples);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = file.size;
  let read = 0;
  let percent = -1;
  const sink = new WritableStream({
    write(chunk) {
      read += chunk.byteLength;
      if (read > size) throw new Error('Size mismatch');
      parser.write(decoder.decode(chunk, { stream: true }));
      const next = Math.floor(100 * read / size);
      if (next !== percent) {
        percent = next;
        onProgress(percent);
      }
    }
  });
  if (await file.slice(0, 2).text() === 'PK') {
    const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
    try {
      const entry = findExport(await reader.getEntries());
      size = entry.uncompressedSize;
      await entry.getData(sink, { checkSignature: true, useWebWorkers: false });
    } finally {
      await reader.close();
    }
  } else {
    await file.stream().pipeTo(sink);
  }
  parser.write(decoder.decode()).close();
  return samples;
}
