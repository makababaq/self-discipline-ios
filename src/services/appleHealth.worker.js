import { readHealthFile } from './appleHealthFile.js';

self.onmessage = async ({ data: { file, range } }) => {
  try {
    const samples = await readHealthFile(file, range, (progress) => self.postMessage({ progress }));
    self.postMessage({ samples });
  } catch {
    // Parser errors can contain health information. Do not expose them to logs or the UI.
    self.postMessage({ error: true });
  }
};
