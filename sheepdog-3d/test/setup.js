globalThis.ProgressEvent ??= class ProgressEvent extends Event {
  constructor(type, init = {}) {
    super(type);
    Object.assign(this, init);
  }
};

const { loadSheepModel } = await import('../src/entities/sheep-model.js');
await loadSheepModel();
