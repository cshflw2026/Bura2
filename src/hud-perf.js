/**
 * In-game Settings -> Performance Report modal view & clipboard copy controller.
 * Keeps hud-settings.js concise and under 400 lines.
 */

import { t } from './i18n.js';
import {
  createPerfSummaryScratch,
  computePerfReport,
  formatPerfReportText,
} from './perf-report.js';

function copyTextFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export function createPerfReportController({
  getLang,
  getPerfState,
  getPerfMeta,
  onBackToSettings,
}) {
  const byId = (id) => document.getElementById(id);
  const dom = {
    view: byId('pause-perf-view'),
    title: byId('perf-title'),
    grid: byId('perf-grid'),
    lblAvg: byId('perf-lbl-avg'),
    valAvg: byId('perf-val-avg'),
    lblP95: byId('perf-lbl-p95'),
    valP95: byId('perf-val-p95'),
    lblP99: byId('perf-lbl-p99'),
    valP99: byId('perf-val-p99'),
    lblWorst: byId('perf-lbl-worst'),
    valWorst: byId('perf-val-worst'),
    lblOver33: byId('perf-lbl-over33'),
    valOver33: byId('perf-val-over33'),
    lblQuality: byId('perf-lbl-quality'),
    valQuality: byId('perf-val-quality'),
    lblDpr: byId('perf-lbl-dpr'),
    valDpr: byId('perf-val-dpr'),
    lblDraws: byId('perf-lbl-draws'),
    valDraws: byId('perf-val-draws'),
    lblTris: byId('perf-lbl-tris'),
    valTris: byId('perf-val-tris'),
    lblRagdolls: byId('perf-lbl-ragdolls'),
    valRagdolls: byId('perf-val-ragdolls'),
    btnCopy: byId('btn-perf-copy'),
    btnBack: byId('btn-perf-back'),
    feedback: byId('perf-feedback'),
  };

  const summary = createPerfSummaryScratch();
  let isOpen = false;
  let feedbackKey = '';

  function qualityTierLabel(lang, tier) {
    if (tier === 'low') return t(lang, 'tierLow');
    if (tier === 'medium') return t(lang, 'tierMedium');
    return t(lang, 'tierHigh');
  }

  function refresh() {
    const lang = getLang();
    const state = getPerfState();
    const meta = getPerfMeta();
    computePerfReport(state, meta, summary);

    if (dom.title) dom.title.textContent = t(lang, 'perfReportBtn');
    if (dom.lblAvg) dom.lblAvg.textContent = t(lang, 'perfAvgLabel');
    if (dom.lblP95) dom.lblP95.textContent = t(lang, 'perfP95Label');
    if (dom.lblP99) dom.lblP99.textContent = t(lang, 'perfP99Label');
    if (dom.lblWorst) dom.lblWorst.textContent = t(lang, 'perfWorstLabel');
    if (dom.lblOver33) dom.lblOver33.textContent = t(lang, 'perfOver33Label');
    if (dom.lblQuality) dom.lblQuality.textContent = t(lang, 'perfQualityLabel');
    if (dom.lblDpr) dom.lblDpr.textContent = t(lang, 'perfDprLabel');
    if (dom.lblDraws) dom.lblDraws.textContent = t(lang, 'perfDrawsLabel');
    if (dom.lblTris) dom.lblTris.textContent = t(lang, 'perfTrisLabel');
    if (dom.lblRagdolls) dom.lblRagdolls.textContent = t(lang, 'perfRagdollsLabel');

    const qText = qualityTierLabel(lang, summary.qualityTier);
    if (dom.valAvg) dom.valAvg.textContent = `${summary.avgMs.toFixed(1)} ms · ${summary.fps.toFixed(0)} FPS`;
    if (dom.valP95) dom.valP95.textContent = `${summary.p95Ms.toFixed(1)} ms`;
    if (dom.valP99) dom.valP99.textContent = `${summary.p99Ms.toFixed(1)} ms`;
    if (dom.valWorst) dom.valWorst.textContent = `${summary.worstMs.toFixed(1)} ms`;
    if (dom.valOver33) dom.valOver33.textContent = `${summary.over33Pct.toFixed(1)}%`;
    if (dom.valQuality) dom.valQuality.textContent = qText;
    if (dom.valDpr) dom.valDpr.textContent = `${summary.dpr.toFixed(2)} (${Math.round(summary.resScale * 100)}%)`;
    if (dom.valDraws) dom.valDraws.textContent = String(Math.round(summary.drawCalls));
    if (dom.valTris) dom.valTris.textContent = String(Math.round(summary.triangles));
    if (dom.valRagdolls) dom.valRagdolls.textContent = String(Math.round(summary.activeRagdolls));

    if (dom.btnCopy) dom.btnCopy.textContent = t(lang, 'copyBtn');
    if (dom.btnBack) dom.btnBack.textContent = t(lang, 'settingsBack');
    if (dom.feedback) {
      dom.feedback.hidden = !feedbackKey;
      if (feedbackKey) dom.feedback.textContent = t(lang, feedbackKey);
    }
  }

  function getPlainText() {
    const lang = getLang();
    computePerfReport(getPerfState(), getPerfMeta(), summary);
    return formatPerfReportText(summary, {
      title: t(lang, 'perfReportBtn'),
      avg: t(lang, 'perfAvgLabel'),
      p95: t(lang, 'perfP95Label'),
      p99: t(lang, 'perfP99Label'),
      worst: t(lang, 'perfWorstLabel'),
      over33: t(lang, 'perfOver33Label'),
      quality: t(lang, 'perfQualityLabel'),
      qualityValue: qualityTierLabel(lang, summary.qualityTier),
      dpr: t(lang, 'perfDprLabel'),
      draws: t(lang, 'perfDrawsLabel'),
      tris: t(lang, 'perfTrisLabel'),
      ragdolls: t(lang, 'perfRagdollsLabel'),
    });
  }

  function show() {
    isOpen = true;
    feedbackKey = '';
    if (dom.view) dom.view.hidden = false;
    refresh();
  }

  function hide() {
    isOpen = false;
    feedbackKey = '';
    if (dom.view) dom.view.hidden = true;
  }

  dom.btnCopy?.addEventListener('click', async () => {
    const text = getPlainText();
    let ok = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = copyTextFallback(text);
      }
    } else {
      ok = copyTextFallback(text);
    }
    feedbackKey = ok ? 'perfCopied' : 'perfCopyFail';
    refresh();
  });

  dom.btnBack?.addEventListener('click', () => {
    hide();
    onBackToSettings?.();
  });

  return {
    show,
    hide,
    refresh,
    getPlainText,
    isOpen: () => isOpen,
  };
}
