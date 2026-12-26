import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APPROVED_AD_PLACEMENTS,
  buildAdsterraBannerScriptUrl,
  canLoadAds,
  isApprovedAdPlacement,
  isValidAdScriptHost,
} from './adLoader';

const ROOT_DIR = process.cwd();

function collectFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT_DIR, full).replace(/\\/g, '/');
    if (
      rel === 'node_modules' ||
      rel === 'dist' ||
      rel === 'dist-ssr' ||
      rel === 'backup-before-ads-cleanup' ||
      rel === 'backup-before-trust-crawl-fixes' ||
      rel === 'backup-before-tech-fixes' ||
      rel === 'backup-before-action-follow-speed' ||
      rel === 'backup-before-export-expectations' ||
      rel.startsWith('public/ffmpeg') ||
      rel.startsWith('public/fonts') ||
      rel.startsWith('public/assets/aistudio')
    ) {
      continue;
    }
    if (entry.isDirectory()) {
      collectFiles(full, exts, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (exts.has(ext) || entry.name === '.env.example' || entry.name === 'ads.txt') {
        out.push(full);
      }
    }
  }
  return out;
}

const VALID_AD_INPUT = {
  adsEnabled: true,
  network: 'adsterra',
  publisherId: 'pub12345',
  scriptHost: 'https://ads.example.com',
  slotKey: 'unit_abcdef123456',
  consent: 'accepted' as const,
  isProcessing: false,
  placement: 'footer',
};

test('canLoadAds enforces flag, network, owner config, consent, processing pause, and approved placement', () => {
  assert.equal(canLoadAds(VALID_AD_INPUT), true);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, adsEnabled: false }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, network: 'placeholder' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, network: 'monetag' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, consent: 'pending' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, consent: 'essential' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, isProcessing: true }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, publisherId: '' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, publisherId: 'placeholder' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, scriptHost: '' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, scriptHost: 'http://ads.example.com' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, slotKey: '' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, slotKey: 'none' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, placement: 'popunder' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, placement: 'social-bar' }), false);
  assert.equal(canLoadAds({ ...VALID_AD_INPUT, placement: 'interstitial' }), false);
  assert.deepEqual([...APPROVED_AD_PLACEMENTS], ['sidebar', 'below-editor', 'footer']);
  assert.equal(isApprovedAdPlacement('sidebar'), true);
  assert.equal(isApprovedAdPlacement('overlay'), false);
});

test('buildAdsterraBannerScriptUrl requires valid HTTPS host and slot token', () => {
  assert.equal(
    buildAdsterraBannerScriptUrl('https://ads.example.com/', 'unit_1234'),
    'https://ads.example.com/unit_1234/invoke.js'
  );
  assert.equal(buildAdsterraBannerScriptUrl('http://ads.example.com', 'unit_1234'), null);
  assert.equal(buildAdsterraBannerScriptUrl('', 'unit_1234'), null);
  assert.equal(buildAdsterraBannerScriptUrl('https://ads.example.com', ''), null);
  assert.equal(isValidAdScriptHost('https://ads.example.com?x=1'), false);
});

test('source files contain no Monetag, Propeller, popunder, Social Bar, push, or SW registration code', () => {
  const exts = new Set(['.ts', '.tsx', '.js', '.mjs', '.html', '.css', '.json', '.webmanifest', '.txt']);
  const files = [
    ...collectFiles(path.join(ROOT_DIR, 'src'), exts),
    ...collectFiles(path.join(ROOT_DIR, 'public'), exts),
    path.join(ROOT_DIR, 'index.html'),
    path.join(ROOT_DIR, '.env.example'),
  ];

  const bannedPatterns: Array<{ label: string; pattern: RegExp }> = [
    { label: 'Monetag reference', pattern: /monetag/i },
    { label: 'PropellerAds reference', pattern: /propeller/i },
    { label: 'abscloud.org popunder loader', pattern: /abscloud\.org/i },
    { label: 'bauval.org social bar loader', pattern: /bauval\.org/i },
    { label: 'data-cfasync ad loader', pattern: /data-cfasync/i },
    { label: 'data-zone attribute', pattern: /data-zone/i },
    { label: 'zoneId field', pattern: /\bzoneId\b/i },
    { label: 'in-page push loader', pattern: /in-page\s+push/i },
    { label: 'Notification.requestPermission call', pattern: /Notification\.requestPermission/i },
    { label: 'PushManager reference', pattern: /\bPushManager\b/ },
    { label: 'serviceWorker.register call', pattern: /serviceWorker\.register/i },
  ];

  for (const file of files) {
    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
    if (
      rel === 'src/utils/adsSafety.test.ts' ||
      rel === 'src/utils/seo.test.ts' ||
      rel === 'public/sw.js'
    ) {
      continue;
    }
    const content = fs.readFileSync(file, 'utf8');
    for (const rule of bannedPatterns) {
      assert.equal(
        rule.pattern.test(content),
        false,
        `Forbidden pattern (${rule.label}) found in ${rel}`
      );
    }
  }
});

test('public/sw.js is strictly a self-destroying cleanup worker', () => {
  const swPath = path.join(ROOT_DIR, 'public/sw.js');
  assert.equal(fs.existsSync(swPath), true, 'public/sw.js must exist to clean stale workers');
  const content = fs.readFileSync(swPath, 'utf8');
  assert.match(content, /skipWaiting\s*\(/);
  assert.match(content, /caches\.delete\s*\(/);
  assert.match(content, /registration\.unregister\s*\(/);
  assert.doesNotMatch(content, /addEventListener\s*\(\s*['"](fetch|push|notificationclick)['"]/i);
  assert.doesNotMatch(content, /showNotification/i);
  assert.doesNotMatch(content, /importScripts/i);
});

test('Adsterra script injection exists in only one module and ads.txt has no invented IDs', () => {
  const srcFiles = collectFiles(path.join(ROOT_DIR, 'src'), new Set(['.ts', '.tsx', '.js']));
  const filesInjectingAdScript = srcFiles.filter((file) => {
    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
    if (rel.endsWith('.test.ts')) return false;
    const text = fs.readFileSync(file, 'utf8');
    return /invoke\.js|dataset\.adNetwork\s*=|script\.src\s*=.*ad/i.test(text);
  });

  assert.deepEqual(
    filesInjectingAdScript.map((f) => path.relative(ROOT_DIR, f).replace(/\\/g, '/')),
    ['src/utils/adLoader.ts'],
    'Adsterra script injection must exist in only one module (src/utils/adLoader.ts)'
  );

  const adsTxt = fs.readFileSync(path.join(ROOT_DIR, 'public/ads.txt'), 'utf8');
  const activeLines = adsTxt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  assert.equal(
    activeLines.length,
    0,
    'public/ads.txt must stay comment-only until owner supplies real Adsterra lines'
  );
  assert.doesNotMatch(adsTxt, /monetag|propeller/i);
});

test('AdSlot is never placed inside upload area, editor controls, export panel, or dialogs', () => {
  const editorPath = path.join(ROOT_DIR, 'src/pages/EditorPage.tsx');
  const editorSrc = fs.readFileSync(editorPath, 'utf8');
  const lines = editorSrc.split(/\r?\n/);

  const uploadStart = lines.findIndex((l) => l.includes('data-testid="editor-upload-area"'));
  const exportStart = lines.findIndex((l) => l.includes('data-testid="editor-export-panel"'));
  const dialogStart = lines.findIndex((l) => l.includes('role="dialog"'));
  const adSlotLines = lines
    .map((line, idx) => ({ line, idx }))
    .filter(({ line }) => line.includes('<AdSlot'))
    .map(({ idx }) => idx);

  assert.ok(uploadStart > -1, 'Expected editor-upload-area marker');
  assert.ok(exportStart > -1, 'Expected editor-export-panel marker');
  assert.ok(dialogStart > -1, 'Expected role="dialog" marker');
  assert.ok(adSlotLines.length > 0, 'Expected AdSlot placements in EditorPage');

  for (const adIdx of adSlotLines) {
    assert.ok(
      adIdx > exportStart + 100 && adIdx < dialogStart,
      `AdSlot at line ${adIdx + 1} must be strictly after Export/Download panel and before dialogs`
    );
  }

  const layoutSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Layout.tsx'), 'utf8');
  const footerIdx = layoutSrc.indexOf('<footer');
  const layoutAdIdx = layoutSrc.indexOf('<AdSlot');
  assert.ok(footerIdx > -1 && layoutAdIdx > footerIdx, 'Layout AdSlot must live inside <footer>');

  const homeSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/pages/HomePage.tsx'), 'utf8');
  const homeAdIdx = homeSrc.indexOf('<AdSlot');
  assert.ok(homeAdIdx > Math.floor(homeSrc.length * 0.85), 'HomePage AdSlot must sit at bottom outside hero upload area');
});
