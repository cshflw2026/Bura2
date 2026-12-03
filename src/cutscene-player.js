/**
 * Cutscene Letterbox, Skip Button, and Subtitle Overlay Controller.
 * Binds pre-existing DOM elements in index.html and syncs only on state transitions.
 */

import { t } from './i18n.js';
import { CUTSCENE_STATES } from './cutscenes.js';
import { SPEAKER_STYLES } from './mission-definitions.js';
import { splitSubtitleLines } from './subtitles.js';

export function createCutsceneOverlayController({ onSkip } = {}) {
  const overlay = document.getElementById('cutscene-overlay');
  const btnSkip = document.getElementById('btn-cutscene-skip');
  const subBox = document.getElementById('subtitle-box');
  const subSpeaker = document.getElementById('subtitle-speaker');
  const subText = document.getElementById('subtitle-text');

  btnSkip?.addEventListener('click', () => onSkip?.());

  let lastCutKey = '';
  let lastSubKey = '';
  let lastOpacityStr = '';
  let hideTimer = 0;

  return {
    reset() {
      lastCutKey = '';
      lastSubKey = '';
      lastOpacityStr = '';
      hideTimer = 0;
      if (overlay) {
        overlay.classList.remove('is-active');
        overlay.hidden = true;
      }
      if (btnSkip) btnSkip.hidden = true;
      if (subBox) {
        subBox.hidden = true;
        subBox.style.opacity = '0';
      }
    },

    sync({ cutsceneRuntime, subtitleState, lang, modalOpen = false, dt = 0 }) {
      const playing = Boolean(cutsceneRuntime && cutsceneRuntime.status === CUTSCENE_STATES.PLAYING && !modalOpen);
      const canSkip = playing && Boolean(cutsceneRuntime.canSkip);
      const cutKey = `${playing ? 1 : 0}|${canSkip ? 1 : 0}|${lang}`;

      if (cutKey !== lastCutKey) {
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

      if (!playing && overlay && !overlay.hidden) {
        hideTimer = Math.max(0, hideTimer - (dt || 0));
        if (hideTimer <= 0) overlay.hidden = true;
      }

      // Resolve active subtitle source: cutscene subtitle takes priority over radio SPEAK queue
      let speakerKey = '';
      let textStr = '';
      let opacity = 0;

      if (playing && cutsceneRuntime.subtitle.active && cutsceneRuntime.subtitle.opacity > 0.005) {
        speakerKey = cutsceneRuntime.subtitle.speaker || '';
        textStr = splitSubtitleLines(t(lang, cutsceneRuntime.subtitle.textKey)).join('\n');
        opacity = cutsceneRuntime.subtitle.opacity;
      } else if (!modalOpen && subtitleState && subtitleState.active && subtitleState.opacity > 0.005) {
        speakerKey = subtitleState.active.speakerKey || '';
        const rawText = subtitleState.active.textKey
          ? t(lang, subtitleState.active.textKey)
          : subtitleState.active.text;
        textStr = splitSubtitleLines(rawText).join('\n');
        opacity = subtitleState.opacity;
      }

      const showSub = Boolean(textStr && opacity > 0.005);
      const subKey = showSub ? `${speakerKey}|${textStr}|${lang}` : 'hidden';

      if (subBox) {
        if (subKey !== lastSubKey) {
          lastSubKey = subKey;
          subBox.hidden = !showSub;
          if (showSub) {
            const style = SPEAKER_STYLES[speakerKey] || SPEAKER_STYLES.dino;
            if (subSpeaker) {
              subSpeaker.textContent = t(lang, style.nameKey);
              subSpeaker.style.color = style.color;
            }
            if (subText) subText.textContent = textStr;
          }
        }
        const opStr = showSub ? opacity.toFixed(2) : '0';
        if (opStr !== lastOpacityStr) {
          lastOpacityStr = opStr;
          subBox.style.opacity = opStr;
        }
      }
    },
  };
}
