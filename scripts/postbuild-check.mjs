import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const CLOUDFLARE_LIMIT_BYTES = 25 * 1024 * 1024; // 25 MiB

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, results);
    } else if (entry.isFile()) {
      results.push({
        relPath: path.relative(distDir, fullPath).replace(/\\/g, '/'),
        sizeBytes: fs.statSync(fullPath).size,
      });
    }
  }
  return results;
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function checkDeploymentSizes() {
  if (!fs.existsSync(distDir)) {
    console.warn('[postbuild] dist/ directory not found.');
    return;
  }

  const allFiles = walkFiles(distDir).sort((a, b) => b.sizeBytes - a.sizeBytes);
  const top10 = allFiles.slice(0, 10);
  const totalBytes = allFiles.reduce((acc, f) => acc + f.sizeBytes, 0);

  console.log(`\n[postbuild] Top 10 largest files in dist/ (total ${formatMiB(totalBytes)}):`);
  for (const file of top10) {
    const flag = file.sizeBytes > CLOUDFLARE_LIMIT_BYTES ? ' [> 25 MiB Cloudflare limit]' : '';
    console.log(`  - ${file.relPath.padEnd(42)} ${formatMiB(file.sizeBytes)}${flag}`);
  }

  const oversized = allFiles.filter((f) => f.sizeBytes > CLOUDFLARE_LIMIT_BYTES);
  if (oversized.length > 0) {
    console.warn(
      `\n[postbuild] WARNING: ${oversized.length} file(s) exceed Cloudflare Pages' 25 MiB per-file cap:`
    );
    for (const file of oversized) {
      console.warn(`  * ${file.relPath} (${formatMiB(file.sizeBytes)})`);
    }
    console.warn(
      `[postbuild] Tip: Host large ffmpeg-core.wasm (~31 MiB) on an R2/CDN origin with CORS enabled and set VITE_FFMPEG_CORE_BASE_URL (in .env) when deploying to Cloudflare Pages, or deploy cleanly to GitHub Pages / a host with larger asset limits.\n`
    );
  }
}

function isVerificationHtml(relPath) {
  return /^google[a-z0-9]+\.html$/i.test(relPath) || relPath.startsWith('assets/');
}

function checkPreRenderedHtml() {
  const allHtmlFiles = walkFiles(distDir).filter((f) => f.relPath.endsWith('.html'));
  const verificationHtmlFiles = allHtmlFiles.filter((f) => /^google[a-z0-9]+\.html$/i.test(f.relPath));
  const htmlFiles = allHtmlFiles.filter((f) => !isVerificationHtml(f.relPath));
  let errors = 0;

  for (const vf of verificationHtmlFiles) {
    const content = fs.readFileSync(path.join(distDir, vf.relPath), 'utf8').trim();
    if (!content.startsWith('google-site-verification:')) {
      console.error(`[seo-audit] Invalid Google verification file ${vf.relPath}`);
      errors++;
    }
  }

  const knownStaticTargets = new Set(
    htmlFiles
      .filter((f) => f.relPath !== '404.html')
      .map((f) => {
        if (f.relPath === 'index.html') return '/';
        return '/' + f.relPath.replace(/\/index\.html$/, '');
      })
  );

  const seenTitles = new Map();
  const seenDescriptions = new Map();

  for (const file of htmlFiles) {
    const fullPath = path.join(distDir, file.relPath);
    const html = fs.readFileSync(fullPath, 'utf8');
    const is404 = file.relPath === '404.html';

    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    if (!titleMatch) {
      console.error(`[seo-audit] Missing <title> in ${file.relPath}`);
      errors++;
    } else {
      const titleText = titleMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      if (titleText.length > 60) {
        console.error(`[seo-audit] Title exceeds 60 chars (${titleText.length}) in ${file.relPath}`);
        errors++;
      }
      if (!is404) {
        if (seenTitles.has(titleText)) {
          console.error(`[seo-audit] Duplicate title "${titleText}" in ${file.relPath} and ${seenTitles.get(titleText)}`);
          errors++;
        }
        seenTitles.set(titleText, file.relPath);
      }
    }

    const descMatch = html.match(/<meta name="description" content="([^"]+)"/);
    if (!descMatch) {
      console.error(`[seo-audit] Missing meta description in ${file.relPath}`);
      errors++;
    } else {
      const descText = descMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      if (descText.length > 160) {
        console.error(`[seo-audit] Meta description exceeds 160 chars (${descText.length}) in ${file.relPath}`);
        errors++;
      }
      if (!is404) {
        if (seenDescriptions.has(descText)) {
          console.error(`[seo-audit] Duplicate description in ${file.relPath} and ${seenDescriptions.get(descText)}`);
          errors++;
        }
        seenDescriptions.set(descText, file.relPath);
      }
    }

    if (!/<link rel="canonical" href="https?:\/\/[^"]+"/.test(html)) {
      console.error(`[seo-audit] Missing absolute canonical URL in ${file.relPath}`);
      errors++;
    }
    for (const ogProp of ['og:title', 'og:description', 'og:type', 'og:url', 'og:image']) {
      if (!new RegExp(`<meta property="${ogProp}" content="[^"]+"`).test(html)) {
        console.error(`[seo-audit] Missing ${ogProp} in ${file.relPath}`);
        errors++;
      }
    }
    if (!is404 && /content="noindex/i.test(html)) {
      console.error(`[seo-audit] Unexpected noindex tag in ${file.relPath}`);
      errors++;
    }

    const headingLevels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
    const h1Count = headingLevels.filter((lvl) => lvl === 1).length;
    if (h1Count !== 1) {
      console.error(`[seo-audit] Expected exactly 1 <h1> in ${file.relPath}, found ${h1Count}`);
      errors++;
    }
    if (headingLevels.length === 0 || headingLevels[0] !== 1) {
      console.error(`[seo-audit] First heading must be <h1> in ${file.relPath}`);
      errors++;
    }
    for (let i = 1; i < headingLevels.length; i++) {
      if (headingLevels[i] - headingLevels[i - 1] > 1) {
        console.error(
          `[seo-audit] Skipped heading level h${headingLevels[i - 1]} -> h${headingLevels[i]} in ${file.relPath}`
        );
        errors++;
      }
    }

    const jsonLdMatches = html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g);
    const jsonLdTypes = new Set();
    for (const match of jsonLdMatches) {
      try {
        const parsed = JSON.parse(match[1]);
        if (parsed && typeof parsed['@type'] === 'string') {
          jsonLdTypes.add(parsed['@type']);
        }
      } catch {
        console.error(`[seo-audit] Invalid JSON-LD block in ${file.relPath}`);
        errors++;
      }
    }
    if (file.relPath === 'guides/index.html' || file.relPath === 'templates/index.html') {
      for (const reqType of ['BreadcrumbList', 'CollectionPage', 'ItemList']) {
        if (!jsonLdTypes.has(reqType)) {
          console.error(`[seo-audit] Missing ${reqType} JSON-LD in ${file.relPath}`);
          errors++;
        }
      }
    }

    if (/Cookie Notice \(Placeholder\)|2025-05-15|hello@cliplab1\.example/i.test(html)) {
      console.error(`[seo-audit] Stale placeholder/date/example text found in ${file.relPath}`);
      errors++;
    }

    if (html.includes('<!--cliplab-ssr-outlet-->')) {
      console.error(`[seo-audit] Unreplaced SSR outlet placeholder in ${file.relPath}`);
      errors++;
    }

    // Internal link audit across rendered <a> hrefs
    const hrefMatches = html.matchAll(/<a[^>]+href="(\/[^"#?]*)"/g);
    for (const match of hrefMatches) {
      const target = match[1];
      if (knownStaticTargets.has(target)) continue;
      const diskCandidate = path.join(distDir, target.replace(/^\/+/, ''));
      if (!fs.existsSync(diskCandidate)) {
        console.error(`[link-audit] Broken internal link "${target}" found in ${file.relPath}`);
        errors++;
      }
    }
  }

  // Sitemap & robots audit
  const sitemapPath = path.join(distDir, 'sitemap.xml');
  const robotsPath = path.join(distDir, 'robots.txt');
  const llmsPath = path.join(distDir, 'llms.txt');
  if (!fs.existsSync(sitemapPath) || !fs.existsSync(robotsPath) || !fs.existsSync(llmsPath)) {
    console.error('[seo-audit] Missing sitemap.xml, robots.txt, or llms.txt in dist/');
    errors++;
  } else {
    const sitemap = fs.readFileSync(sitemapPath, 'utf8');
    if (sitemap.includes('?template=')) {
      console.error('[seo-audit] sitemap.xml must not include ?template= URLs');
      errors++;
    }
    const lastmods = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
    for (const d of lastmods) {
      if (d < '2026-11-20' || d === '2025-05-15') {
        console.error(`[seo-audit] Invalid sitemap lastmod "${d}"`);
        errors++;
      }
    }

    const robots = fs.readFileSync(robotsPath, 'utf8');
    if (!robots.includes('Allow: /') || !robots.includes('Sitemap: ') || /Disallow: \/(\*\.js|\*\.css|\*\.wasm|assets|ffmpeg)/i.test(robots)) {
      console.error('[seo-audit] robots.txt must allow resources and link to sitemap.xml');
      errors++;
    }

    const llms = fs.readFileSync(llmsPath, 'utf8');
    if (/\.example\b|2025-05-15/i.test(llms)) {
      console.error('[seo-audit] llms.txt contains .example address or stale date');
      errors++;
    }
  }

  if (errors > 0) {
    throw new Error(`[seo-audit] Failed with ${errors} HTML verification issue(s).`);
  }
  console.log(`[seo-audit] Verified ${htmlFiles.length} pre-rendered HTML files, heading hierarchy, JSON-LD, sitemap, robots, and internal links cleanly.`);
}

function checkAdsSafetyInDist() {
  const allFiles = walkFiles(distDir);
  const scannable = allFiles.filter((f) => {
    if (
      f.relPath.startsWith('ffmpeg/') ||
      f.relPath.startsWith('fonts/') ||
      f.relPath.startsWith('assets/aistudio/') ||
      f.relPath === 'sw.js' ||
      f.relPath.endsWith('.wasm') ||
      f.relPath.endsWith('.png') ||
      f.relPath.endsWith('.ico') ||
      f.relPath.endsWith('.ttf')
    ) {
      return false;
    }
    return /\.(html|js|mjs|css|txt|xml|webmanifest)$/i.test(f.relPath);
  });

  const rules = [
    { label: 'monetag', regex: /monetag/i },
    { label: 'propeller', regex: /propeller/i },
    { label: 'abscloud.org', regex: /abscloud\.org/i },
    { label: 'bauval.org', regex: /bauval\.org/i },
    { label: 'data-cfasync', regex: /data-cfasync/i },
    { label: 'data-zone', regex: /data-zone/i },
    { label: 'zoneId', regex: /\bzoneId\b/i },
    { label: 'Notification.requestPermission', regex: /Notification\.requestPermission/i },
    { label: 'serviceWorker.register', regex: /serviceWorker\.register/i },
  ];

  let errors = 0;
  for (const file of scannable) {
    const text = fs.readFileSync(path.join(distDir, file.relPath), 'utf8');
    for (const rule of rules) {
      if (rule.regex.test(text)) {
        console.error(`[ads-audit] Forbidden "${rule.label}" found in dist/${file.relPath}`);
        errors++;
      }
    }
  }

  const swFile = path.join(distDir, 'sw.js');
  if (!fs.existsSync(swFile)) {
    console.error('[ads-audit] Missing self-destroying dist/sw.js');
    errors++;
  } else {
    const swText = fs.readFileSync(swFile, 'utf8');
    if (
      !swText.includes('registration.unregister') ||
      !swText.includes('caches.delete') ||
      /addEventListener\s*\(\s*['"](fetch|push|notificationclick)['"]/i.test(swText)
    ) {
      console.error('[ads-audit] dist/sw.js is not strictly self-destroying');
      errors++;
    }
  }

  const gscFile = path.join(distDir, 'google978630c5644c9416.html');
  if (!fs.existsSync(gscFile)) {
    console.error('[ads-audit] Missing dist/google978630c5644c9416.html');
    errors++;
  }

  if (errors > 0) {
    throw new Error(`[ads-audit] Failed with ${errors} ad safety issue(s) in dist/.`);
  }
  console.log(`[ads-audit] Scanned ${scannable.length} built files cleanly (zero banned ad/push/SW code).`);
}

checkDeploymentSizes();
checkPreRenderedHtml();
checkAdsSafetyInDist();
