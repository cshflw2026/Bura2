/**
 * localStorage save adapter with 5s debounced autosave, lifecycle flushes,
 * in-memory fallback, and non-blocking storage warning state.
 */

import { SAVE_SCHEMA_VERSION, validateAndParseSave } from './save-schema.js';

export const SAVE_STORAGE_KEY = 'lukavala_save_v2';
export const AUTOSAVE_DEBOUNCE_MS = 5000;

export function getBrowserLocalStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private mode / security block
  }
  return null;
}

export function createSaveStorageAdapter(storageProvider = getBrowserLocalStorage, debounceMs = AUTOSAVE_DEBOUNCE_MS) {
  let memorySnapshot = null;
  let dirty = false;
  let lastWriteAtMs = -Infinity;
  let storageWarning = false;
  let forceFail = false;

  const resolveStorage = () => (typeof storageProvider === 'function' ? storageProvider() : storageProvider);

  function load() {
    const store = resolveStorage();
    if (!store || forceFail) {
      storageWarning = true;
      return { ok: false, saveData: memorySnapshot, errorCode: 'storage_unavailable', warning: true };
    }
    try {
      const raw = store.getItem(SAVE_STORAGE_KEY);
      storageWarning = false;
      if (!raw) return { ok: true, saveData: null, errorCode: '', warning: false };
      const parsed = validateAndParseSave(raw);
      if (!parsed.ok) {
        return { ok: false, saveData: null, errorCode: parsed.errorCode, warning: false };
      }
      memorySnapshot = parsed.data;
      if (parsed.migratedFrom && parsed.data.version === SAVE_SCHEMA_VERSION) {
        writeNow(parsed.data);
      }
      return { ok: true, saveData: parsed.data, errorCode: '', warning: storageWarning };
    } catch {
      storageWarning = true;
      return { ok: false, saveData: memorySnapshot, errorCode: 'storage_read_failed', warning: true };
    }
  }

  function writeNow(snapshot, nowMs = 0) {
    memorySnapshot = snapshot;
    lastWriteAtMs = nowMs;
    dirty = false;
    const store = resolveStorage();
    if (!store || forceFail) {
      storageWarning = true;
      return false;
    }
    try {
      store.setItem(SAVE_STORAGE_KEY, JSON.stringify(snapshot));
      storageWarning = false;
      return true;
    } catch {
      storageWarning = true;
      return false;
    }
  }

  function markDirty() {
    dirty = true;
  }

  function maybeAutosave(nowMs, buildSnapshot) {
    if (!dirty) return false;
    if (nowMs - lastWriteAtMs < debounceMs) return false;
    return writeNow(buildSnapshot(), nowMs);
  }

  function flushNow(nowMs, buildSnapshot) {
    return writeNow(buildSnapshot(), nowMs);
  }

  function clearSave() {
    memorySnapshot = null;
    dirty = false;
    const store = resolveStorage();
    if (!store || forceFail) {
      storageWarning = true;
      return false;
    }
    try {
      store.removeItem(SAVE_STORAGE_KEY);
      storageWarning = false;
      return true;
    } catch {
      storageWarning = true;
      return false;
    }
  }

  return {
    load,
    writeNow,
    markDirty,
    maybeAutosave,
    flushNow,
    clearSave,
    hasWarning: () => storageWarning,
    getMemorySnapshot: () => memorySnapshot,
    setSimulatedFailure: (fail) => {
      forceFail = Boolean(fail);
      storageWarning = forceFail;
    },
  };
}
