import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFfmpegArgs, getProcessingMode, getTargetDimensions, escapeDrawtext } from './ffmpegArgs';
import type { ExportSettings, LogoOverlayConfig, TextOverlayConfig, ClipSegment } from '../types/editor';

const baseSegment: ClipSegment = {
  id: 'seg-1',
  name: 'Opening Clutch',
  startTime: 2,
  endTime: 10,
};

const baseSettings: ExportSettings = {
  aspect: '16:9',
  keepOriginalFraming: true,
  verticalMode: 'fill-crop',
  reframeMode: 'manual',
  lockPosition: false,
  ignoreHudEdges: true,
  foregroundSizePercent: 100,
  cropX: 0.5,
  cropY: 0.5,
  zoom: { punchZoom: 1, slowZoom: false, pulseOnPeaks: false },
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

const disabledText: TextOverlayConfig = {
  enabled: false,
  text: '',
  position: 'bottom',
  font: 'sans-bold',
  fontSize: 48,
  color: '#ffffff',
  outlineColor: '#000000',
  outlineWidth: 3,
  startTime: 2,
  endTime: 10,
};

const disabledLogo: LogoOverlayConfig = {
  enabled: false,
  fileName: '',
  dataUrl: '',
  corner: 'top-right',
  sizePercent: 18,
  opacity: 0.85,
};

test('uses fast-copy (-c copy) when no crop, text, logo, captions, zoom, speed, or audio edits are applied', () => {
  const mode = getProcessingMode(baseSettings, disabledText, disabledLogo);
  assert.equal(mode, 'fast-copy');

  const result = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings: baseSettings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
  });

  assert.equal(result.mode, 'fast-copy');
  assert.ok(result.args.includes('-c'));
  assert.ok(result.args.includes('copy'));
  assert.equal(result.args.includes('libx264'), false);
});

test('uses re-encode with boxblur split graph and foreground size for 9:16 blurred background mode', () => {
  const settings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    verticalMode: 'blur-bg',
    reframeMode: 'blur-bg',
    foregroundSizePercent: 120,
    quality: 'shorts',
  };
  const result = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
  });

  assert.equal(result.mode, 're-encode');
  const filterIdx = result.args.indexOf('-filter_complex');
  assert.ok(filterIdx !== -1);
  const graph = result.args[filterIdx + 1];
  assert.match(graph, /split=2\[bg\]\[fg\]/);
  assert.match(graph, /boxblur=20:2/);
  assert.match(graph, /scale=1296:-2/);
  assert.ok(result.args.includes('libx264'));
});

test('builds smart-follow piecewise crop, eval=frame scale+crop zoom, and ass caption filter in one pass without zoompan', () => {
  const settings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    verticalMode: 'fill-crop',
    reframeMode: 'smart-follow',
    zoom: { punchZoom: 1.15, slowZoom: true, pulseOnPeaks: true },
  };
  const result = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
    cropPath: [
      { time: 2, cropX: 0.3, cropY: 0.5 },
      { time: 4, cropX: 0.7, cropY: 0.5 },
    ],
    peakTimes: [5.5],
    captions: {
      config: {
        enabled: true,
        preset: 'bold-pop',
        position: 'bottom',
        offsetPercent: 16,
        font: 'display-bold',
        fontSize: 64,
        textColor: '#ffffff',
        highlightColor: '#e59a24',
        outlineWidth: 5,
        backgroundBox: false,
        wordsPerLine: 3,
        uppercase: true,
        popIn: true,
        showSafeZoneGuide: true,
      },
      lines: [{ id: '1', startTime: 3, endTime: 6, text: 'LOOK AT THIS' }],
      assVirtualPath: 'captions.ass',
    },
  });

  const graph = result.args[result.args.indexOf('-filter_complex') + 1];
  assert.match(graph, /fps=24,crop=w='/);
  assert.match(graph, /iw-ow/);
  assert.match(graph, /if\(lt\(t,/);
  assert.equal(/zoompan=/.test(graph), false, 'zoompan must be replaced by cheaper scale+crop');
  assert.equal(
    /force_original_aspect_ratio=increase/.test(graph),
    false,
    'non-blur framing must crop before scaling instead of upscaling first'
  );
  assert.match(graph, /scale=w='trunc\(1080\*\(/);
  assert.match(graph, /:eval=frame:flags=fast_bilinear,crop=1080:1920:'\(iw-1080\)\/2':'\(ih-1920\)\/2'/);
  // Single rescale pass across framing + zoom
  assert.equal((graph.match(/scale=/g) ?? []).length, 1);
  assert.match(graph, /ass=filename='captions\.ass':fontsdir='\/fonts'/);
  // Quality flags must remain preserved
  assert.ok(result.args.includes('-crf'));
  assert.equal(result.args[result.args.indexOf('-crf') + 1], '23');
  assert.equal(result.args[result.args.indexOf('-preset') + 1], 'veryfast');
});

test('static punch zoom and no-zoom manual crop each perform only one scale operation', () => {
  const staticZoomSettings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    reframeMode: 'smart-follow',
    zoom: { punchZoom: 1.15, slowZoom: false, pulseOnPeaks: false },
  };
  const staticRes = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings: staticZoomSettings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
    cropPath: [{ time: 2, cropX: 0.4, cropY: 0.5 }],
    peakTimes: [],
  });
  const staticGraph = staticRes.args[staticRes.args.indexOf('-filter_complex') + 1];
  assert.equal((staticGraph.match(/scale=/g) ?? []).length, 1);
  assert.equal(/fps=24/.test(staticGraph), false, 'static punch zoom keeps full framerate');
  assert.match(staticGraph, /crop=w=trunc\(iw\/1\.150\/2\)\*2:.*scale=1080:1920:flags=bilinear/);

  const noZoomSettings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    reframeMode: 'manual',
    zoom: { punchZoom: 1, slowZoom: false, pulseOnPeaks: false },
  };
  const noZoomRes = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings: noZoomSettings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
  });
  const noZoomGraph = noZoomRes.args[noZoomRes.args.indexOf('-filter_complex') + 1];
  assert.equal((noZoomGraph.match(/scale=/g) ?? []).length, 1);
  assert.match(noZoomGraph, /crop=w=.*:x='\(iw-ow\)\*0\.500':y='\(ih-oh\)\*0\.500',scale=1080:1920:flags=bilinear/);
});

test('blur-bg with animated peak pulse applies fps=24 once inside buildZoomFilter without zoompan', () => {
  const settings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    verticalMode: 'blur-bg',
    reframeMode: 'blur-bg',
    zoom: { punchZoom: 1.0, slowZoom: false, pulseOnPeaks: true },
  };
  const res = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
    peakTimes: [4.5],
  });
  const graph = res.args[res.args.indexOf('-filter_complex') + 1];
  assert.match(graph, /boxblur=20:2/);
  assert.match(graph, /\[v_framed\]fps=24,scale=w='trunc\(1080\*\(min\(1\.5,/);
  assert.equal(/zoompan=/.test(graph), false);
});

test('builds split-layout gameplay + facecam vstack graph', () => {
  const settings: ExportSettings = {
    ...baseSettings,
    aspect: '9:16',
    keepOriginalFraming: false,
    reframeMode: 'split-layout',
  };
  const result = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings,
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
  });
  const graph = result.args[result.args.indexOf('-filter_complex') + 1];
  assert.match(graph, /vstack=inputs=2/);
});

test('escapeDrawtext escapes colons, quotes, and percent signs', () => {
  assert.equal(escapeDrawtext("50% win: Let's go"), "50\\% win\\: Let\\'s go");
});

test('fast-720p uses 720x1280 output for 9:16 with CRF 23 veryfast AAC and preserves fast-copy when unedited', () => {
  assert.deepEqual(getTargetDimensions('9:16', 'fast-720p'), { width: 720, height: 1280 });
  assert.deepEqual(getTargetDimensions('9:16', 'shorts'), { width: 1080, height: 1920 });

  // Fast-720p with 9:16 Action Follow settings re-encodes at 720x1280 using libx264 veryfast CRF 23 + AAC
  const reencodeArgs = buildFfmpegArgs({
    inputFileName: 'input.mp4',
    outputFileName: 'out.mp4',
    segment: baseSegment,
    settings: {
      ...baseSettings,
      aspect: '9:16',
      keepOriginalFraming: false,
      reframeMode: 'smart-follow',
      zoom: { punchZoom: 1.15, slowZoom: false, pulseOnPeaks: true },
      quality: 'fast-720p',
    },
    textOverlay: disabledText,
    logoOverlay: disabledLogo,
    cropPath: [
      { time: 2, cropX: 0.3, cropY: 0.5 },
      { time: 4, cropX: 0.7, cropY: 0.5 },
    ],
    peakTimes: [5.5],
  });
  assert.equal(reencodeArgs.mode, 're-encode');
  const graph = reencodeArgs.args[reencodeArgs.args.indexOf('-filter_complex') + 1];
  assert.match(graph, /crop=720:1280/);
  assert.equal(reencodeArgs.args[reencodeArgs.args.indexOf('-c:v') + 1], 'libx264');
  assert.equal(reencodeArgs.args[reencodeArgs.args.indexOf('-preset') + 1], 'veryfast');
  assert.equal(reencodeArgs.args[reencodeArgs.args.indexOf('-crf') + 1], '23');
  assert.equal(reencodeArgs.args[reencodeArgs.args.indexOf('-c:a') + 1], 'aac');

  // Original framing with fast-720p selected and no edits stays fast-copy (-c copy)
  assert.equal(
    getProcessingMode({ ...baseSettings, quality: 'fast-720p' }, disabledText, disabledLogo, false),
    'fast-copy'
  );
});
