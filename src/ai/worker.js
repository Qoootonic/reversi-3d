import { createEngine } from './engine.js';

const ready = createEngine();

self.onmessage = async ({ data }) => {
  try {
    const engine = await ready;
    self.postMessage({ id: data.id, result: engine[data.method](...data.args) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message ?? error) });
  }
};
