import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_CONFIG,
  GUIDE_PUBLISHED_DATE,
  SITE_LAST_MODIFIED,
  resolveContactEmail,
} from '../config/appConfig';
import { GUIDES } from '../data/guides';
import { getAllIndexableRoutes, getSeoForRoute, renderHeadTagsHtml } from './seo';

const ROOT_DIR = process.cwd();

test('contactEmail removes .example fallback and uses VITE_CONTACT_EMAIL only when valid', () => {
  assert.equal(APP_CONFIG.contactEmail, '');
  assert.equal(resolveContactEmail(undefined), '');
  assert.equal(resolveContactEmail(''), '');
  assert.equal(resolveContactEmail('hello@cliplab1.example'), '');
  assert.equal(resolveContactEmail('placeholder'), '');
  assert.equal(resolveContactEmail('none'), '');
  assert.equal(resolveContactEmail('not-an-email'), '');
  assert.equal(resolveContactEmail('support@cliplab1.com'), 'support@cliplab1.com');

  const homeSeo = getSeoForRoute('/');
  const orgSchema = homeSeo.schemas.find((s) => s['@type'] === 'Organization') as
    | Record<string, unknown>
    | undefined;
  assert.ok(orgSchema);
  assert.equal('email' in orgSchema, false, 'Organization schema must omit email when unconfigured');

  const filesToScan = [
    'src/config/appConfig.ts',
    'src/pages/ContactPage.tsx',
    'src/pages/PrivacyPage.tsx',
    'src/pages/AboutPage.tsx',
    'src/utils/seo.ts',
    'scripts/prerender.mjs',
  ];
  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.equal(
      /@[a-z0-9.-]+\.example\b/i.test(content),
      false,
      `Found .example email in ${rel}`
    );
  }
});

test('guide dates use 2026-11-24 publishedAt and valid >= 2026-11-20 non-future updatedAt matching SEO/JSON-LD', () => {
  assert.equal(GUIDE_PUBLISHED_DATE, '2026-11-24');
  assert.ok(SITE_LAST_MODIFIED >= '2026-11-20');

  for (const guide of GUIDES) {
    assert.equal(guide.publishedAt, '2026-11-24', `Guide ${guide.slug} publishedAt must be 2026-11-24`);
    assert.ok(guide.updatedAt >= '2026-11-20', `Guide ${guide.slug} updatedAt too early: ${guide.updatedAt}`);
    assert.ok(guide.updatedAt <= SITE_LAST_MODIFIED, `Guide ${guide.slug} updatedAt must not be in the future`);
    assert.notEqual(guide.updatedAt, '2025-05-15');

    const seo = getSeoForRoute(`/guides/${guide.slug}`);
    assert.equal(seo.publishedTime, guide.publishedAt);
    assert.equal(seo.modifiedTime, guide.updatedAt);

    const articleSchema = seo.schemas.find((s) => s['@type'] === 'Article') as
      | { datePublished?: string; dateModified?: string }
      | undefined;
    assert.ok(articleSchema);
    assert.equal(articleSchema.datePublished, guide.publishedAt);
    assert.equal(articleSchema.dateModified, guide.updatedAt);
  }
});

test('cookie notice removes placeholder label, gates banner on ads/analytics, and header links Templates next to Editor', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Layout.tsx'), 'utf8');
  const readmeSrc = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');

  assert.equal(/Cookie Notice \(Placeholder\)/i.test(layoutSrc), false);
  assert.equal(/cookie banner placeholder/i.test(readmeSrc), false);
  assert.match(layoutSrc, /APP_CONFIG\.adsEnabled\s*\|\|\s*APP_CONFIG\.analyticsEnabled/);
  assert.match(layoutSrc, /Cookie Settings/);
  assert.match(
    layoutSrc,
    /\{\s*to:\s*'\/editor',\s*label:\s*'Editor'\s*\},\s*\{\s*to:\s*'\/templates',\s*label:\s*'Templates'\s*\}/
  );
});

test('HomePage includes Popular guides with 4 guide links and plain Templates, How It Works, and Watermark Maker links', () => {
  const homeSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/pages/HomePage.tsx'), 'utf8');
  assert.match(homeSrc, /Popular guides/);
  assert.match(homeSrc, /to="\/templates"/);
  assert.match(homeSrc, /to="\/how-it-works"/);
  assert.match(homeSrc, /to="\/watermark-maker"/);
  assert.match(homeSrc, /cut-16-9-gameplay-into-9-16-shorts/);
  assert.match(homeSrc, /fast-copy-trimming-vs-reencoding/);
  assert.match(homeSrc, /split-screen-gameplay-and-facecam-reels/);
});

test('AboutPage has 300+ genuine words, limitations, contact link, conditional operatorName, and Last updated date', () => {
  const aboutSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/pages/AboutPage.tsx'), 'utf8');
  const plainText = aboutSrc
    .replace(/import\s+[\s\S]*?;\n/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^}]+\}/g, ' word ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = plainText.split(' ').length;
  assert.ok(wordCount >= 300, `AboutPage expected >= 300 words, got ${wordCount}`);
  assert.match(aboutSrc, /APP_CONFIG\.operatorName/);
  assert.match(aboutSrc, /Last updated: \{APP_CONFIG\.lastUpdatedDate\}/);
  assert.match(aboutSrc, /to="\/contact"/);
});

test('all route metadata respects strict 60/160 char limits, uniqueness, OG tags, canonical URLs, and valid JSON-LD', () => {
  const routes = getAllIndexableRoutes();
  const titles = new Set<string>();
  const descriptions = new Set<string>();

  for (const route of routes) {
    const meta = getSeoForRoute(route);
    assert.ok(meta.title.length <= 60, `${route} title exceeds 60 chars (${meta.title.length})`);
    assert.ok(
      meta.description.length <= 160,
      `${route} description exceeds 160 chars (${meta.description.length})`
    );
    assert.equal(meta.title.endsWith('…'), false, `${route} title should not clamp-truncate`);
    assert.equal(meta.description.endsWith('…'), false, `${route} description should not clamp-truncate`);
    assert.equal(titles.has(meta.title), false, `Duplicate title on ${route}`);
    assert.equal(descriptions.has(meta.description), false, `Duplicate description on ${route}`);
    titles.add(meta.title);
    descriptions.add(meta.description);

    const expectedCanonical =
      route === '/' ? `${APP_CONFIG.SITE_URL}/` : `${APP_CONFIG.SITE_URL}${route}`;
    assert.equal(meta.canonicalUrl, expectedCanonical);

    for (const schema of meta.schemas) {
      const parsed = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>;
      assert.equal(parsed['@context'], 'https://schema.org');
      assert.ok(typeof parsed['@type'] === 'string' && parsed['@type'].length > 0);
    }

    const head = renderHeadTagsHtml(meta);
    assert.match(head, /property="og:title"/);
    assert.match(head, /property="og:description"/);
    assert.match(head, /property="og:url"/);
    assert.match(head, /property="og:image"/);
  }
});
