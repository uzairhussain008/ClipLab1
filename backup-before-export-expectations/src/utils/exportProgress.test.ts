import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExportSettings } from '../types/editor';
import {
  computeExportEta,
  shouldWarnZoomSlowOnPhones,
  ZOOM_PHONE_SPEED_WARNING,
} from './exportProgress';

const BASE_SETTINGS: ExportSettings = {
  aspect: '9:16',
  keepOriginalFraming: false,
  verticalMode: 'fill-crop',
  reframeMode: 'smart-follow',
  lockPosition: false,
  ignoreHudEdges: true,
  foregroundSizePercent: 100,
  cropX: 0.5,
  cropY: 0.5,
  zoom: { punchZoom: 1.15, slowZoom: false, pulseOnPeaks: true },
  splitLayout: {
    gameplayRatioPercent: 65,
    backgroundMode: 'fill',
    gameplayBox: { x: 0.05, y: 0.05, w: 0.9, h: 0.75 },
    facecamBox: { x: 0.7, y: 0.65, w: 0.25, h: 0.3 },
  },
  speed: 1,
  muted: false,
  volume: 1,
  quality: 'balanced',
  format: 'mp4',
};

test('computeExportEta omits ETA for fast-copy and computes readable ETA for re-encodes', () => {
  assert.equal(
    computeExportEta({ encodeProgress: 0.5, elapsedMs: 10000, mode: 'fast-copy' }),
    null
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.01, elapsedMs: 5000, mode: 're-encode' }),
    'Calculating time remaining...'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.25, elapsedMs: 1200, mode: 're-encode' }),
    'Calculating time remaining...'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 1.0, elapsedMs: 150, mode: 're-encode' }),
    'Calculating time remaining...'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.25, elapsedMs: 10000, mode: 're-encode' }),
    '~30s remaining'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.5, elapsedMs: 75000, mode: 're-encode' }),
    '~1m 15s remaining'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.5, elapsedMs: 60000, mode: 're-encode' }),
    '~1m remaining'
  );
  assert.equal(
    computeExportEta({ encodeProgress: 0.995, elapsedMs: 90000, mode: 're-encode' }),
    'Almost done...'
  );
});

test('shouldWarnZoomSlowOnPhones flags long clips with animated zoom pulse or slow zoom', () => {
  assert.equal(ZOOM_PHONE_SPEED_WARNING, 'Zoom effects make export slower on phones.');
  assert.equal(
    shouldWarnZoomSlowOnPhones({ clipDurationSec: 30, settings: BASE_SETTINGS }),
    true
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 20,
      settings: {
        ...BASE_SETTINGS,
        zoom: { punchZoom: 1.0, slowZoom: true, pulseOnPeaks: false },
      },
    }),
    true
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({ clipDurationSec: 10, settings: BASE_SETTINGS }),
    false
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 30,
      settings: {
        ...BASE_SETTINGS,
        zoom: { punchZoom: 1.15, slowZoom: false, pulseOnPeaks: false },
      },
    }),
    false
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 30,
      settings: { ...BASE_SETTINGS, keepOriginalFraming: true },
    }),
    false
  );
});
