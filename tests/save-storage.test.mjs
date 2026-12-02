import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSaveData } from '../src/save-schema.js';
import { SAVE_STORAGE_KEY, createSaveStorageAdapter } from '../src/save-storage.js';

function createMemoryStorage(initial = {}, throwOnWrite = false) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (throwOnWrite) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k) => {
      if (throwOnWrite) throw new Error('SecurityError');
      map.delete(k);
    },
  };
}

test('save adapter throttles autosave to once per 5s and flushes immediately on lifecycle hooks', () => {
  const mem = createMemoryStorage();
  const adapter = createSaveStorageAdapter(mem, 5000);
  let snap = createDefaultSaveData();
  snap.walletCents = 55500;

  assert.equal(adapter.writeNow(snap, 1000), true);
  assert.equal(adapter.hasWarning(), false);

  snap = { ...snap, walletCents: 60000 };
  adapter.markDirty();
  // Before 5s elapsed -> throttled
  assert.equal(adapter.maybeAutosave(4000, () => snap), false);
  assert.equal(JSON.parse(mem.getItem(SAVE_STORAGE_KEY)).walletCents, 55500);

  // After 5s elapsed -> writes
  assert.equal(adapter.maybeAutosave(6200, () => snap), true);
  assert.equal(JSON.parse(mem.getItem(SAVE_STORAGE_KEY)).walletCents, 60000);

  // Immediate flush (pagehide / visibilitychange)
  snap = { ...snap, walletCents: 61200 };
  assert.equal(adapter.flushNow(6300, () => snap), true);
  assert.equal(JSON.parse(mem.getItem(SAVE_STORAGE_KEY)).walletCents, 61200);
});

test('save adapter flags non-blocking warning and preserves memory state when storage fails', () => {
  const broken = createMemoryStorage({}, true);
  const adapter = createSaveStorageAdapter(broken, 5000);
  const snap = createDefaultSaveData();
  snap.walletCents = 77700;

  assert.equal(adapter.writeNow(snap, 100), false);
  assert.equal(adapter.hasWarning(), true);
  assert.equal(adapter.getMemorySnapshot().walletCents, 77700);
});
