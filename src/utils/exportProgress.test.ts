import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExportSettings } from '../types/editor';
import {
  computeDeviceExportEstimate,
  computeExportEta,
  FAST_COPY_INSTANT_NOTE,
  formatDeviceEstimateLabel,
  getDefaultExportQuality,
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

test('getDefaultExportQuality preselects fast-720p when clip > 20s or device is mobile/low-memory', () => {
  assert.equal(getDefaultExportQuality({ clipDurationSec: 12, isMobileOrLowMemory: false }), 'balanced');
  assert.equal(getDefaultExportQuality({ clipDurationSec: 20, isMobileOrLowMemory: false }), 'balanced');
  assert.equal(getDefaultExportQuality({ clipDurationSec: 20.1, isMobileOrLowMemory: false }), 'fast-720p');
  assert.equal(getDefaultExportQuality({ clipDurationSec: 30, isMobileOrLowMemory: false }), 'fast-720p');
  assert.equal(getDefaultExportQuality({ clipDurationSec: 8, isMobileOrLowMemory: true }), 'fast-720p');
  assert.equal(getDefaultExportQuality({ clipDurationSec: 45, isMobileOrLowMemory: true }), 'fast-720p');
});

test('computeDeviceExportEstimate extrapolates benchmark duration honestly and returns null on invalid data', () => {
  const threeMin = computeDeviceExportEstimate({
    benchDurationSec: 2,
    benchElapsedMs: 11000,
    clipDurationSec: 30,
  });
  assert.ok(threeMin);
  assert.equal(threeMin.estimatedTotalMs, 165000);
  assert.equal(threeMin.label, 'About 3 minutes on this device (estimate)');

  const oneMin = computeDeviceExportEstimate({
    benchDurationSec: 2,
    benchElapsedMs: 4200,
    clipDurationSec: 30,
  });
  assert.ok(oneMin);
  assert.equal(oneMin.label, 'About 1 minute on this device (estimate)');

  const twoMin = computeDeviceExportEstimate({
    benchDurationSec: 2,
    benchElapsedMs: 6500,
    clipDurationSec: 30,
  });
  assert.ok(twoMin);
  assert.equal(twoMin.label, 'About 2 minutes on this device (estimate)');

  assert.equal(formatDeviceEstimateLabel(12000), 'About 12 seconds on this device (estimate)');

  assert.equal(
    computeDeviceExportEstimate({ benchDurationSec: 0, benchElapsedMs: 5000, clipDurationSec: 30 }),
    null
  );
  assert.equal(
    computeDeviceExportEstimate({ benchDurationSec: 2, benchElapsedMs: 0, clipDurationSec: 30 }),
    null
  );
  assert.equal(
    computeDeviceExportEstimate({ benchDurationSec: 2, benchElapsedMs: Number.NaN, clipDurationSec: 30 }),
    null
  );
});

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

test('shouldWarnZoomSlowOnPhones flags long clips and zoom effects for re-encode and stays off for fast-copy', () => {
  assert.match(ZOOM_PHONE_SPEED_WARNING, /long clips/i);
  assert.match(ZOOM_PHONE_SPEED_WARNING, /zoom effects make exports slower on phones/i);
  assert.match(ZOOM_PHONE_SPEED_WARNING, /30 seconds or less/i);
  assert.equal(FAST_COPY_INSTANT_NOTE, 'No re-encode: this export should be near-instant');

  assert.equal(
    shouldWarnZoomSlowOnPhones({ clipDurationSec: 30, settings: BASE_SETTINGS, mode: 're-encode' }),
    true
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 20,
      settings: {
        ...BASE_SETTINGS,
        zoom: { punchZoom: 1.0, slowZoom: true, pulseOnPeaks: false },
      },
      mode: 're-encode',
    }),
    true
  );
  assert.equal(
    shouldWarnZoomSlowOnPhones({ clipDurationSec: 10, settings: BASE_SETTINGS, mode: 're-encode' }),
    false
  );
  // > 30s re-encode even without zoom still triggers long clip warning
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 35,
      settings: {
        ...BASE_SETTINGS,
        zoom: { punchZoom: 1.0, slowZoom: false, pulseOnPeaks: false },
      },
      mode: 're-encode',
    }),
    true
  );
  // <= 30s without animated zoom does not trigger
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 30,
      settings: {
        ...BASE_SETTINGS,
        zoom: { punchZoom: 1.15, slowZoom: false, pulseOnPeaks: false },
      },
      mode: 're-encode',
    }),
    false
  );
  // Fast copy never warns
  assert.equal(
    shouldWarnZoomSlowOnPhones({
      clipDurationSec: 45,
      settings: { ...BASE_SETTINGS, keepOriginalFraming: true },
      mode: 'fast-copy',
    }),
    false
  );
});
