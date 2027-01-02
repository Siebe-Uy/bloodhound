import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const REPO_DIR = path.resolve(SITE_DIR, '..');

test('Task 1: site/index.html contains required landmarks, SVG ink filters, and interactive hooks', () => {
  const htmlPath = path.join(SITE_DIR, 'index.html');
  assert.ok(fs.existsSync(htmlPath), 'site/index.html must exist');
  const html = fs.readFileSync(htmlPath, 'utf8');

  assert.match(html, /<html[^>]+data-theme="dark"/, 'html root should default to data-theme="dark"');
  for (const id of ['top', 'bench', 'preview', 'core', 'hardening', 'download']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing landmark #${id}`);
  }
  assert.match(html, /id="bh-stamp-ink"/, 'missing inline SVG filter #bh-stamp-ink');
  assert.match(html, /id="bh-stamp-ink-2"/, 'missing inline SVG filter #bh-stamp-ink-2');
  assert.match(html, /href="\.\/styles\.css"/, 'missing link to ./styles.css');
  assert.match(html, /src="\.\/app\.js"/, 'missing script src ./app.js');
  assert.match(html, /href="\.\/favicon\.svg"/, 'missing favicon link');

  const requiredHooks = [
    'data-theme-toggle',
    'data-hero-download',
    'data-hero-download-label',
    'data-release-version',
    'data-rival-btn="zen"',
    'data-rival-btn="firefox"',
    'data-bench-body',
    'data-preview-root',
    'data-ws-btn',
    'data-split-toggle',
    'data-cmdk-open',
    'data-cmdk-modal',
    'data-cmdk-input',
    'data-cmdk-results',
    'data-code-tab',
    'data-code-panel',
    'data-platform-card',
    'data-copy-btn',
  ];
  for (const hook of requiredHooks) {
    assert.ok(html.includes(hook), `missing interactive hook: ${hook}`);
  }
});

test('Task 1: brand SVG assets referenced in site/index.html exist on disk', () => {
  const requiredAssets = [
    'favicon.svg',
    'assets/bloodhound-logo.svg',
    'assets/bloodhound-logo-mono.svg',
    'assets/bloodhound-app-icon.svg',
  ];
  for (const rel of requiredAssets) {
    const full = path.join(SITE_DIR, rel);
    assert.ok(fs.existsSync(full), `missing site asset: ${rel}`);
  }
});

test('Task 1: .github/workflows/pages.yml deploys site/ via GitHub Pages actions', () => {
  const wfPath = path.join(REPO_DIR, '.github', 'workflows', 'pages.yml');
  assert.ok(fs.existsSync(wfPath), '.github/workflows/pages.yml must exist');
  const yml = fs.readFileSync(wfPath, 'utf8');

  assert.match(yml, /branches:\s*\[\s*main\s*\]|-\s*main/, 'workflow must trigger on main');
  assert.match(yml, /workflow_dispatch:/, 'workflow must allow workflow_dispatch');
  assert.match(yml, /pages:\s*write/, 'workflow must grant pages: write');
  assert.match(yml, /id-token:\s*write/, 'workflow must grant id-token: write');
  assert.match(yml, /actions\/configure-pages@v5/, 'workflow must use actions/configure-pages@v5');
  assert.match(yml, /actions\/upload-pages-artifact@v3/, 'workflow must use actions/upload-pages-artifact@v3');
  assert.match(yml, /path:\s*site/, 'workflow must upload path: site');
  assert.match(yml, /actions\/deploy-pages@v4/, 'workflow must use actions/deploy-pages@v4');
});

test('Task 2: site/styles.css implements Bloodhound tokens, light parity, ink stamp, and zero AI-slop effects', () => {
  const cssPath = path.join(SITE_DIR, 'styles.css');
  assert.ok(fs.existsSync(cssPath), 'site/styles.css must exist');
  const css = fs.readFileSync(cssPath, 'utf8');

  for (const hex of ['#0D0E12', '#13151B', '#1A1D25', '#D91F3E', '#FFFFFF', '#F7F7F9']) {
    assert.ok(css.toUpperCase().includes(hex), `missing Bloodhound palette token ${hex}`);
  }
  assert.match(css, /\[data-theme="light"\]/, 'missing light theme parity block');
  assert.match(css, /url\(#bh-stamp-ink\)/, 'missing crimson ink-stamp SVG filter reference');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'missing prefers-reduced-motion rule');
  assert.doesNotMatch(css, /backdrop-filter\s*:/i, 'DESIGN.md §7 forbids backdrop-filter / glassmorphism');
  assert.doesNotMatch(css, /radial-gradient\s*\(/i, 'DESIGN.md §7 forbids radial crimson glows / decorative gradients');
});

test('Task 3: BENCHMARKS and computeDelta match docs/benchmarks.md verbatim', async () => {
  const { BENCHMARKS, computeDelta } = await import('../lib.js');
  assert.equal(BENCHMARKS.length, 7, 'expected 7 benchmark metrics');

  const idleRam = BENCHMARKS.find((b) => b.id === 'idle-ram');
  assert.equal(idleRam.bloodhound, 1395.2);
  assert.equal(idleRam.zen, 3036.6);
  assert.equal(idleRam.firefox, 1919.5);
  assert.deepEqual(computeDelta(idleRam.bloodhound, idleRam.zen), {
    pct: -54.1,
    formatted: '-54.1%',
    isWin: true,
  });
  assert.deepEqual(computeDelta(idleRam.bloodhound, idleRam.firefox), {
    pct: -27.3,
    formatted: '-27.3%',
    isWin: true,
  });

  const multiRam = BENCHMARKS.find((b) => b.id === 'multi-ram');
  assert.equal(computeDelta(multiRam.bloodhound, multiRam.zen).formatted, '-60.1%');

  const coldStart = BENCHMARKS.find((b) => b.id === 'cold-startup');
  assert.deepEqual(computeDelta(coldStart.bloodhound, coldStart.firefox), {
    pct: 5.4,
    formatted: '+5.4%',
    isWin: false,
  });
});

test('Task 3: detectPlatform handles macOS, Linux x86_64/arm64, Windows, and unknown UA', async () => {
  const { detectPlatform } = await import('../lib.js');

  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)').os, 'macos');
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)').assetKey, 'macos-dmg');

  const linuxX64 = detectPlatform('Mozilla/5.0 (X11; Linux x86_64)');
  assert.equal(linuxX64.os, 'linux');
  assert.equal(linuxX64.arch, 'x86_64');
  assert.equal(linuxX64.assetKey, 'linux-appimage-x64');

  const linuxArm = detectPlatform('Mozilla/5.0 (X11; Linux aarch64)');
  assert.equal(linuxArm.os, 'linux');
  assert.equal(linuxArm.arch, 'arm64');

  const win = detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  assert.equal(win.os, 'windows');
  assert.equal(win.assetKey, 'windows-exe-x64');

  const unknown = detectPlatform('CustomBot/1.0');
  assert.equal(unknown.os, 'unknown');
  assert.equal(unknown.label, 'Download Bloodhound');
});

test('Task 3: matchReleaseAssets resolves platform binaries and degrades cleanly on null/empty', async () => {
  const { matchReleaseAssets, RELEASES_FALLBACK_URL } = await import('../lib.js');

  const fallback = matchReleaseAssets(null);
  assert.equal(fallback.fallbackUrl, RELEASES_FALLBACK_URL);
  assert.equal(fallback.checksumsUrl, RELEASES_FALLBACK_URL);
  assert.deepEqual(fallback.assets, {});

  const resolved = matchReleaseAssets({
    tag_name: 'v0.1.0',
    html_url: 'https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.1.0',
    assets: [
      { name: 'Bloodhound-0.1.0-macos-arm64.dmg', browser_download_url: 'https://example.test/macos.dmg', size: 120 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-macos-arm64.tar.gz', browser_download_url: 'https://example.test/macos.tar.gz', size: 110 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-linux-x86_64.AppImage', browser_download_url: 'https://example.test/linux.AppImage', size: 105 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-linux-x86_64.deb', browser_download_url: 'https://example.test/linux.deb', size: 95 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-linux-x86_64.tar.gz', browser_download_url: 'https://example.test/linux.tar.gz', size: 98 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-windows-x86_64-setup.exe', browser_download_url: 'https://example.test/win-setup.exe', size: 102 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-windows-x86_64.zip', browser_download_url: 'https://example.test/win.zip', size: 108 * 1024 * 1024 },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.test/SHA256SUMS.txt', size: 1024 },
    ],
  });

  assert.equal(resolved.tag, 'v0.1.0');
  assert.equal(resolved.assets['macos-dmg'].url, 'https://example.test/macos.dmg');
  assert.equal(resolved.assets['linux-appimage-x64'].url, 'https://example.test/linux.AppImage');
  assert.equal(resolved.assets['windows-exe-x64'].url, 'https://example.test/win-setup.exe');
  assert.equal(resolved.checksumsUrl, 'https://example.test/SHA256SUMS.txt');
});

test('Task 3: fuzzyScore and clampSplitRatio handle boundary and empty inputs', async () => {
  const { fuzzyScore, clampSplitRatio } = await import('../lib.js');

  assert.equal(fuzzyScore('', 'Anything'), 0);
  assert.equal(fuzzyScore('xyz', 'Bloodhound'), null);
  const startHit = fuzzyScore('bh', 'Bloodhound');
  const midHit = fuzzyScore('bh', 'My-Bloodhound');
  assert.ok(startHit > midHit, 'start-of-string match should score higher than mid-string match');

  assert.equal(clampSplitRatio(0.05), 0.25);
  assert.equal(clampSplitRatio(0.5), 0.5);
  assert.equal(clampSplitRatio(0.95), 0.75);
});

test('Task 3: site/app.js exists and guards localStorage with try/catch', () => {
  const appPath = path.join(SITE_DIR, 'app.js');
  assert.ok(fs.existsSync(appPath), 'site/app.js must exist');
  const src = fs.readFileSync(appPath, 'utf8');
  assert.match(src, /try\s*\{[\s\S]*localStorage[\s\S]*\}\s*catch/, 'localStorage access must be guarded by try/catch');
});

test('Fix pass: detectPlatform returns arch-matched assetKeys and rejects mobile/CrOS UAs', async () => {
  const { detectPlatform } = await import('../lib.js');

  const linuxArm = detectPlatform('Mozilla/5.0 (X11; Linux aarch64)');
  assert.equal(linuxArm.assetKey, 'linux-appimage-arm64');

  const winArm = detectPlatform('Mozilla/5.0 (Windows NT 10.0; ARM64)');
  assert.equal(winArm.arch, 'x86_64');
  assert.equal(winArm.assetKey, 'windows-exe-x64');

  for (const ua of [
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
    'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36',
  ]) {
    const res = detectPlatform(ua);
    assert.equal(res.os, 'unknown', `expected mobile/CrOS UA to map to unknown: ${ua}`);
    assert.equal(res.label, 'Download Bloodhound');
  }
});

test('Fix pass: matchReleaseAssets resolves linux arm64 assets and rejects non-https URLs', async () => {
  const { matchReleaseAssets, RELEASES_FALLBACK_URL } = await import('../lib.js');

  const resolved = matchReleaseAssets({
    tag_name: 'v0.1.0',
    html_url: 'javascript:alert(1)',
    assets: [
      { name: 'Bloodhound-0.1.0-linux-arm64.AppImage', browser_download_url: 'https://example.test/linux-arm64.AppImage', size: 100 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-linux-arm64.deb', browser_download_url: 'https://example.test/linux-arm64.deb', size: 95 * 1024 * 1024 },
      { name: 'Bloodhound-0.1.0-macos-arm64.dmg', browser_download_url: 'http://insecure.test/macos.dmg', size: 100 * 1024 * 1024 },
    ],
  });

  assert.equal(resolved.fallbackUrl, RELEASES_FALLBACK_URL, 'non-https html_url must fall back');
  assert.equal(resolved.assets['linux-appimage-arm64'].url, 'https://example.test/linux-arm64.AppImage');
  assert.equal(resolved.assets['linux-deb-arm64'].url, 'https://example.test/linux-arm64.deb');
  assert.equal(resolved.assets['macos-dmg'], undefined, 'non-https asset URL must be rejected');
});

test('Fix pass: code-panel ink-stamp uses white text for WCAG AA contrast and Cmd+K supports keyboard nav & visibility', () => {
  const css = fs.readFileSync(path.join(SITE_DIR, 'styles.css'), 'utf8');
  assert.match(css, /\.code-panel\s+\.ink-stamp\s*\{[^}]*color:\s*#FFFFFF/i, 'small code-panel ink-stamp must use #FFFFFF text for >=4.5:1 AA contrast');

  const appSrc = fs.readFileSync(path.join(SITE_DIR, 'app.js'), 'utf8');
  assert.match(appSrc, /scrollIntoView/, 'Cmd+K must ensure preview is scrolled into view when opened');
  assert.match(appSrc, /role['"]?\s*,\s*['"]option['"]|role="option"/, 'Cmd+K items must expose role="option"');
  assert.match(appSrc, /ArrowDown/, 'Cmd+K must support ArrowDown/ArrowUp keyboard navigation');
});

test('SEO: site/robots.txt, site/sitemap.xml, and site/CNAME exist and reference getbloodhound.dev', () => {
  const cname = fs.readFileSync(path.join(SITE_DIR, 'CNAME'), 'utf8').trim();
  assert.equal(cname, 'getbloodhound.dev');

  const robots = fs.readFileSync(path.join(SITE_DIR, 'robots.txt'), 'utf8');
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /Allow:\s*\//);
  assert.match(robots, /Sitemap:\s*https:\/\/getbloodhound\.dev\/sitemap\.xml/);

  const sitemap = fs.readFileSync(path.join(SITE_DIR, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<urlset\s+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<loc>https:\/\/getbloodhound\.dev\/<\/loc>/);

  const html = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.match(html, /<title>Bloodhound Browser — A lean Firefox-based browser powered by Blood<\/title>/);
  assert.match(html, /<meta name="description" content="Bloodhound is a lean, non-Chromium desktop browser built on Firefox and powered by the Blood systems language\.">/);
  assert.match(html, /<meta name="robots" content="index, follow">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/getbloodhound\.dev\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/getbloodhound\.dev\/assets\/og-card\.png">/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/getbloodhound\.dev\/assets\/og-card\.png">/);
  assert.match(html, /<script type="application\/ld\+json">/);
  assert.ok(fs.existsSync(path.join(SITE_DIR, 'assets/og-card.png')), 'site/assets/og-card.png must exist');
  assert.doesNotMatch(html, /noindex/i, 'site/index.html must not contain a noindex meta tag');
});



