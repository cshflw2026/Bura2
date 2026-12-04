/**
 * Cutscene Letterbox, Skip Button, and Subtitle Overlay Controller.
 * Binds pre-existing DOM elements in index.html and drives letterbox + subtitle visibility
 * directly from pure cutsceneRuntime.letterboxProgress and subtitle presentation state.
 */

import { t } from './i18n.js';
import { CUTSCENE_STATES } from './cutscenes.js';
import { SPEAKER_STYLES } from './mission-definitions.js';
import { splitSubtitleLines } from './subtitles.js';

export function createCutsceneOverlayController({ onSkip } = {}) {
  const overlay = document.getElementById('cutscene-overlay');
  const topBar = overlay?.querySelector('.letterbox-top') || null;
  const botBar = overlay?.querySelector('.letterbox-bottom') || null;
  const btnSkip = document.getElementById('btn-cutscene-skip');
  const subBox = document.getElementById('subtitle-box');
  const subSpeaker = document.getElementById('subtitle-speaker');
  const subText = document.getElementById('subtitle-text');

  btnSkip?.addEventListener('click', () => onSkip?.());

  let lastCutKey = '';
  let lastSubKey = '';
  let lastOpacityStr = '';
  let lastBarStr = '';
  let hideTimer = 0;

  return {
    reset() {
      lastCutKey = '';
      lastSubKey = '';
      lastOpacityStr = '';
      lastBarStr = '';
      hideTimer = 0;
      if (overlay) {
        overlay.classList.remove('is-active');
        overlay.hidden = true;
      }
      if (topBar) topBar.style.transform = 'translateY(-100%)';
      if (botBar) botBar.style.transform = 'translateY(100%)';
      if (btnSkip) btnSkip.hidden = true;
      if (subBox) {
        subBox.hidden = true;
        subBox.style.opacity = '0';
      }
    },

    sync(opts = {}) {
      const cutsceneRuntime = opts.cutsceneRuntime || opts.cutscene || null;
      const subtitleState = opts.subtitleState || opts.subtitles || null;
      const lang = opts.lang || 'hr';
      const modalOpen = Boolean(opts.modalOpen);
      const dt = opts.dt || 0;
      const playing = Boolean(cutsceneRuntime && cutsceneRuntime.status === CUTSCENE_STATES.PLAYING && !modalOpen);
      const canSkip = playing && Boolean(cutsceneRuntime.canSkip);
      const cutKey = `${playing ? 1 : 0}|${canSkip ? 1 : 0}|${lang}`;

      if (cutKey !== lastCutKey || opts.force) {
        lastCutKey = cutKey;
        if (overlay) {
          if (playing) {
            hideTimer = 0;
            overlay.hidden = false;
            overlay.classList.add('is-active');
          } else {
            overlay.classList.remove('is-active');
            hideTimer = 0.36;
          }
        }
        if (btnSkip) {
          btnSkip.hidden = !canSkip;
          if (canSkip) {
            btnSkip.textContent = t(lang, 'cutsceneSkipBtn');
            btnSkip.setAttribute('aria-label', t(lang, 'cutsceneSkipBtn'));
          }
        }
      }

      const targetProg = playing ? Math.max(0, Math.min(1, cutsceneRuntime.letterboxProgress || 0)) : 0;
      const barStr = targetProg.toFixed(2);
      if (barStr !== lastBarStr || opts.force) {
        lastBarStr = barStr;
        const pct = (1 - targetProg) * 100;
        if (topBar) topBar.style.transform = `translateY(-${pct.toFixed(1)}%)`;
        if (botBar) botBar.style.transform = `translateY(${pct.toFixed(1)}%)`;
      }

      if (!playing && overlay && !overlay.hidden) {
        hideTimer = Math.max(0, hideTimer - dt);
        if (hideTimer <= 0 || targetProg <= 0) overlay.hidden = true;
      }

      // Resolve active subtitle source: cutscene subtitle takes priority over radio SPEAK queue
      let speakerKey = '';
      let remoteTag = '';
      let textStr = '';
      let opacity = 0;

      if (playing && cutsceneRuntime.subtitle.active && cutsceneRuntime.subtitle.opacity > 0.005) {
        speakerKey = cutsceneRuntime.subtitle.speaker || '';
        remoteTag = cutsceneRuntime.subtitle.remote || '';
        textStr = splitSubtitleLines(t(lang, cutsceneRuntime.subtitle.textKey)).join('\n');
        opacity = cutsceneRuntime.subtitle.opacity;
      } else if (!modalOpen && subtitleState && subtitleState.active && subtitleState.opacity > 0.005) {
        speakerKey = subtitleState.active.speakerKey || '';
        remoteTag = subtitleState.active.remote || '';
        const rawText = subtitleState.active.textKey
          ? t(lang, subtitleState.active.textKey)
          : subtitleState.active.text;
        textStr = splitSubtitleLines(rawText).join('\n');
        opacity = subtitleState.opacity;
      }

      const showSub = Boolean(textStr && opacity > 0.005);
      const subKey = showSub ? `${speakerKey}|${remoteTag}|${textStr}|${lang}` : 'hidden';

      if (subBox) {
        if (subKey !== lastSubKey || opts.force) {
          lastSubKey = subKey;
          subBox.hidden = !showSub;
          if (showSub) {
            const style = SPEAKER_STYLES[speakerKey] || SPEAKER_STYLES.dino;
            if (subSpeaker) {
              const suffixKey = remoteTag === 'phone' ? 'speakerSuffixPhone' : (remoteTag === 'radio' ? 'speakerSuffixRadio' : '');
              subSpeaker.textContent = suffixKey ? `${t(lang, style.nameKey)} · ${t(lang, suffixKey)}` : t(lang, style.nameKey);
              subSpeaker.style.color = style.color;
            }
            if (subText) subText.textContent = textStr;
          }
        }
        const opStr = showSub ? opacity.toFixed(2) : '0';
        if (opStr !== lastOpacityStr || opts.force) {
          lastOpacityStr = opStr;
          subBox.style.opacity = opStr;
        }
      }
    },
  };
}
