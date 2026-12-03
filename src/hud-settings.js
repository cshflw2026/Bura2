/**
 * Pause & Settings modal controller (language, sound toggle, export/import JSON, reset confirm).
 * Zero per-open/close DOM allocations or listener leaks.
 */

import { t } from './i18n.js';
import { validateAndParseSave } from './save-schema.js';

function mapImportErrorKey(errorCode) {
  if (errorCode === 'malformed_json') return 'importErrMalformed';
  if (errorCode === 'unknown_version') return 'importErrVersion';
  if (errorCode === 'invalid_money') return 'importErrMoney';
  if (errorCode === 'invalid_vehicle') return 'importErrVehicle';
  return 'importErrGeneric';
}

export function createSettingsController({
  getLang,
  getSettings,
  getSnapshot,
  onLanguageToggle,
  onQualityCycle,
  onAimModeToggle,
  onAimAssistToggle,
  onLeftHandedToggle,
  onDriveControlCycle = null,
  onSteerSensitivityChange = null,
  onSoundToggle,
  onBloodCycle = null,
  onImportSave,
  onResetProgress,
  onOpenPerfReport = null,
}) {
  const byId = (id) => document.getElementById(id);
  const dom = {
    mainView: byId('pause-main-view'),
    settingsView: byId('pause-settings-view'),
    btnSettings: byId('btn-settings'),
    settingsTitle: byId('settings-title'),
    btnLang: byId('btn-lang'),
    btnQuality: byId('btn-quality'),
    btnAimMode: byId('btn-aim-mode'),
    btnAimAssist: byId('btn-aim-assist'),
    btnLeftHanded: byId('btn-left-handed'),
    btnDriveControl: byId('btn-drive-control'),
    labelSteerSens: byId('label-steer-sens'),
    rangeSteerSens: byId('range-steer-sens'),
    btnSound: byId('btn-sound'),
    btnBlood: byId('btn-blood'),
    btnExport: byId('btn-export'),
    btnImport: byId('btn-import'),
    fileInput: byId('import-file-input'),
    btnPerfReport: byId('btn-perf-report'),
    btnReset: byId('btn-reset-progress'),
    resetConfirmBox: byId('reset-confirm-box'),
    resetPrompt: byId('reset-confirm-prompt'),
    btnResetYes: byId('btn-reset-yes'),
    btnResetNo: byId('btn-reset-no'),
    feedback: byId('settings-feedback'),
    btnBack: byId('btn-settings-back'),
  };

  function driveControlLabelKey(c) {
    if (c === 'steer_gas') return 'driveControlSteerGas';
    if (c === 'buttons') return 'driveControlButtons';
    return 'driveControlSteerOnly';
  }

  function bloodLabelKey(b) {
    if (b === 'off') return 'bloodOff';
    if (b === 'full') return 'bloodFull';
    return 'bloodReduced';
  }

  function qualityLabelKey(q) {
    if (q === 'low') return 'qualityLow';
    if (q === 'medium') return 'qualityMedium';
    if (q === 'high') return 'qualityHigh';
    return 'qualityAuto';
  }

  let inSettings = false;
  let confirmingReset = false;
  let feedbackKey = '';
  let feedbackIsError = false;

  function syncUI() {
    const lang = getLang();
    const st = getSettings();
    if (dom.mainView) dom.mainView.hidden = inSettings;
    if (dom.settingsView) dom.settingsView.hidden = !inSettings;
    if (dom.btnSettings) dom.btnSettings.textContent = t(lang, 'settingsBtn');
    if (dom.settingsTitle) dom.settingsTitle.textContent = t(lang, 'settingsTitle');
    if (dom.btnLang) dom.btnLang.textContent = t(lang, 'languageToggle');
    if (dom.btnQuality) dom.btnQuality.textContent = t(lang, qualityLabelKey(st.quality));
    if (dom.btnAimMode) dom.btnAimMode.textContent = t(lang, st.aimToggle ? 'aimModeToggle' : 'aimModeHold');
    if (dom.btnAimAssist) dom.btnAimAssist.textContent = t(lang, st.aimAssist !== false ? 'aimAssistOn' : 'aimAssistOff');
    if (dom.btnLeftHanded) dom.btnLeftHanded.textContent = t(lang, st.leftHanded ? 'leftHandedOn' : 'leftHandedOff');
    if (dom.btnDriveControl) dom.btnDriveControl.textContent = t(lang, driveControlLabelKey(st.driveControl));
    const sens = Number.isFinite(st.steerSensitivity) ? Math.round(st.steerSensitivity) : 100;
    if (dom.labelSteerSens) dom.labelSteerSens.textContent = `${t(lang, 'steerSensLabel')}: ${sens}%`;
    if (dom.rangeSteerSens) dom.rangeSteerSens.value = String(sens);
    if (dom.btnSound) dom.btnSound.textContent = t(lang, st.sound ? 'soundToggleOn' : 'soundToggleOff');
    if (dom.btnBlood) dom.btnBlood.textContent = t(lang, bloodLabelKey(st.blood));
    if (dom.btnExport) dom.btnExport.textContent = t(lang, 'exportSave');
    if (dom.btnImport) dom.btnImport.textContent = t(lang, 'importSave');
    if (dom.btnPerfReport) dom.btnPerfReport.textContent = t(lang, 'perfReportBtn');
    if (dom.btnReset) {
      dom.btnReset.textContent = t(lang, 'resetProgress');
      dom.btnReset.hidden = confirmingReset;
    }
    if (dom.resetConfirmBox) dom.resetConfirmBox.hidden = !confirmingReset;
    if (dom.resetPrompt) dom.resetPrompt.textContent = t(lang, 'resetConfirmPrompt');
    if (dom.btnResetYes) dom.btnResetYes.textContent = t(lang, 'resetConfirmYes');
    if (dom.btnResetNo) dom.btnResetNo.textContent = t(lang, 'resetConfirmNo');
    if (dom.btnBack) dom.btnBack.textContent = t(lang, 'settingsBack');
    if (dom.feedback) {
      if (feedbackKey) {
        dom.feedback.hidden = false;
        dom.feedback.textContent = t(lang, feedbackKey);
        dom.feedback.classList.toggle('is-error', feedbackIsError);
      } else {
        dom.feedback.hidden = true;
      }
    }
  }

  function showMain() {
    inSettings = false;
    confirmingReset = false;
    feedbackKey = '';
    feedbackIsError = false;
    syncUI();
  }

  function showSettings() {
    inSettings = true;
    confirmingReset = false;
    feedbackKey = '';
    feedbackIsError = false;
    syncUI();
  }

  function hideSettingsOnly() {
    if (dom.mainView) dom.mainView.hidden = true;
    if (dom.settingsView) dom.settingsView.hidden = true;
  }

  function importRawText(rawText) {
    const parsed = validateAndParseSave(rawText);
    if (!parsed.ok) {
      feedbackKey = mapImportErrorKey(parsed.errorCode);
      feedbackIsError = true;
      syncUI();
      return { ok: false, errorCode: parsed.errorCode };
    }
    onImportSave(parsed.data);
    feedbackKey = 'importDone';
    feedbackIsError = false;
    confirmingReset = false;
    syncUI();
    return { ok: true, errorCode: '' };
  }

  dom.btnSettings?.addEventListener('click', showSettings);
  dom.btnBack?.addEventListener('click', showMain);

  dom.btnLang?.addEventListener('click', () => {
    onLanguageToggle();
    syncUI();
  });

  dom.btnQuality?.addEventListener('click', () => {
    if (onQualityCycle) onQualityCycle();
    syncUI();
  });

  dom.btnAimMode?.addEventListener('click', () => {
    if (onAimModeToggle) onAimModeToggle();
    syncUI();
  });

  dom.btnAimAssist?.addEventListener('click', () => {
    if (onAimAssistToggle) onAimAssistToggle();
    syncUI();
  });

  dom.btnLeftHanded?.addEventListener('click', () => {
    if (onLeftHandedToggle) onLeftHandedToggle();
    syncUI();
  });

  dom.btnDriveControl?.addEventListener('click', () => {
    onDriveControlCycle?.();
    syncUI();
  });

  dom.rangeSteerSens?.addEventListener('input', () => {
    const val = Number(dom.rangeSteerSens.value);
    onSteerSensitivityChange?.(val);
    syncUI();
  });

  dom.btnSound?.addEventListener('click', () => {
    onSoundToggle();
    syncUI();
  });

  dom.btnBlood?.addEventListener('click', () => {
    onBloodCycle?.();
    syncUI();
  });

  dom.btnExport?.addEventListener('click', () => {
    const payload = JSON.stringify(getSnapshot(), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'luka-vala-save.json';
    a.click();
    URL.revokeObjectURL(url);
    feedbackKey = 'exportDone';
    feedbackIsError = false;
    syncUI();
  });

  dom.btnImport?.addEventListener('click', () => {
    if (!dom.fileInput) return;
    dom.fileInput.value = '';
    dom.fileInput.click();
  });

  dom.fileInput?.addEventListener('change', async () => {
    const file = dom.fileInput.files && dom.fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      importRawText(text);
    } catch {
      feedbackKey = 'importErrGeneric';
      feedbackIsError = true;
      syncUI();
    }
  });

  dom.btnReset?.addEventListener('click', () => {
    confirmingReset = true;
    feedbackKey = '';
    syncUI();
  });

  dom.btnResetNo?.addEventListener('click', () => {
    confirmingReset = false;
    syncUI();
  });

  dom.btnResetYes?.addEventListener('click', () => {
    confirmingReset = false;
    onResetProgress();
    feedbackKey = 'resetDone';
    feedbackIsError = false;
    syncUI();
  });

  dom.btnPerfReport?.addEventListener('click', () => {
    if (!onOpenPerfReport) return;
    hideSettingsOnly();
    onOpenPerfReport();
  });

  return {
    syncUI,
    showMain,
    showSettings,
    importRawText,
    isInSettings: () => inSettings,
  };
}

export function createInstallHelper(el) {
  let deferredInstallPrompt = null;
  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  function updateUI() {
    if (isStandalone()) {
      el.btnInstall.hidden = true;
      el.iosHint.hidden = true;
      return;
    }
    el.btnInstall.hidden = !(deferredInstallPrompt || isIOS());
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateUI();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateUI();
  });
  el.btnInstall.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') deferredInstallPrompt = null;
      updateUI();
    } else if (isIOS()) {
      el.iosHint.hidden = !el.iosHint.hidden;
    }
  });
  return { updateUI };
}

export function bindSaveLifecycle(el, saveAdapter, buildSnapshot, getLang, initialWanted, initialDelivery, initialPlayTimeMs) {
  let lastKey = '';
  let lastSavedWallet = initialWanted.walletCents;
  let lastSavedRuns = initialDelivery.runsCompleted + initialDelivery.runsFailed;
  let lastSavedTimeMs = initialPlayTimeMs;

  function syncWarning() {
    if (!el.saveWarning) return;
    const warn = saveAdapter.hasWarning();
    const lang = getLang();
    const key = `${warn ? 1 : 0}|${lang}`;
    if (key === lastKey) return;
    lastKey = key;
    el.saveWarning.hidden = !warn;
    if (warn) el.saveWarning.textContent = t(lang, 'saveWarning');
  }

  function stepAutosave(now, playTimeMs, wanted, delivery) {
    const curRuns = delivery.runsCompleted + delivery.runsFailed;
    if (wanted.walletCents !== lastSavedWallet || curRuns !== lastSavedRuns || playTimeMs - lastSavedTimeMs >= 5000) {
      saveAdapter.markDirty();
      if (saveAdapter.maybeAutosave(now, buildSnapshot)) {
        lastSavedWallet = wanted.walletCents;
        lastSavedRuns = curRuns;
        lastSavedTimeMs = playTimeMs;
      }
      syncWarning();
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveAdapter.flushNow(performance.now(), buildSnapshot);
      syncWarning();
    }
  });
  window.addEventListener('pagehide', () => {
    saveAdapter.flushNow(performance.now(), buildSnapshot);
  });
  return { syncWarning, stepAutosave };
}

