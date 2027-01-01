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

