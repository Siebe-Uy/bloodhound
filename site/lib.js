export const RELEASES_API_URL = 'https://api.github.com/repos/Siebe-Uy/bloodhound/releases/latest';
export const RELEASES_FALLBACK_URL = 'https://github.com/Siebe-Uy/bloodhound/releases/latest';

// Exact measurements from docs/benchmarks.md (Apple M5, 32 GB, macOS 27.4)
export const BENCHMARKS = [
  {
    id: 'multi-ram',
    label: 'Multi-Tab RAM (10 Tabs)',
    unit: 'MB',
    decimals: 1,
    bloodhound: 2278.0,
    zen: 5707.6,
    firefox: 2847.7,
  },
  {
    id: 'idle-ram',
    label: 'Idle RAM (1 Tab, All Procs)',
    unit: 'MB',
    decimals: 1,
    bloodhound: 1395.2,
    zen: 3036.6,
    firefox: 1919.5,
  },
  {
    id: 'multi-load',
    label: 'Multi-Tab Load (10 Tabs)',
    unit: 'ms',
    decimals: 0,
    bloodhound: 956,
    zen: 2180,
    firefox: 939,
  },
  {
    id: 'cold-startup',
    label: 'Cold Startup (First Paint)',
    unit: 'ms',
    decimals: 0,
    bloodhound: 826,
    zen: 1160,
    firefox: 784,
  },
  {
    id: 'idle-procs',
    label: 'Idle Process Count',
    unit: 'procs',
    decimals: 0,
    bloodhound: 7,
    zen: 12,
    firefox: 11,
  },
  {
    id: 'idle-cpu',
    label: 'Idle CPU Overhead',
    unit: 'ms/s',
    decimals: 1,
    bloodhound: 75.0,
    zen: 80.0,
    firefox: 115.0,
  },
  {
    id: 'bundle-size',
    label: 'App Bundle Size on Disk*',
    unit: 'MB',
    decimals: 1,
    bloodhound: 298.4,
    zen: 603.2,
    firefox: 506.9,
  },
];

export function computeDelta(bloodhoundVal, rivalVal) {
  const raw = ((bloodhoundVal - rivalVal) / rivalVal) * 100;
  const pct = Math.round(raw * 10) / 10;
  const sign = pct > 0 ? '+' : '';
  return {
    pct,
    formatted: `${sign}${pct.toFixed(1)}%`,
    isWin: pct < 0,
  };
}

export function detectPlatform(userAgent = '', platform = '') {
  const ua = `${userAgent} ${platform}`.toLowerCase();
  if (/android|iphone|ipad|ipod|cros/.test(ua)) {
    return {
      os: 'unknown',
      arch: 'x86_64',
      label: 'Download Bloodhound',
      assetKey: '',
    };
  }
  const isArm = /arm64|aarch64/.test(ua);

  if (/macintosh|mac os x|darwin/.test(ua)) {
    return {
      os: 'macos',
      arch: 'arm64',
      label: 'Download for macOS (arm64)',
      assetKey: 'macos-dmg',
    };
  }
  if (/windows|win32|win64/.test(ua)) {
    const arch = isArm ? 'arm64' : 'x86_64';
    return {
      os: 'windows',
      arch,
      label: `Download for Windows (${arch})`,
      assetKey: isArm ? 'windows-exe-arm64' : 'windows-exe-x64',
    };
  }
  if (/linux|x11/.test(ua)) {
    const arch = isArm ? 'arm64' : 'x86_64';
    return {
      os: 'linux',
      arch,
      label: `Download for Linux (${arch})`,
      assetKey: isArm ? 'linux-appimage-arm64' : 'linux-appimage-x64',
    };
  }
  return {
    os: 'unknown',
    arch: 'x86_64',
    label: 'Download Bloodhound',
    assetKey: '',
  };
}

function isSafeHttpsUrl(value) {
  return typeof value === 'string' && value.startsWith('https://');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function matchReleaseAssets(releaseJson) {
  const base = {
    tag: '',
    fallbackUrl: RELEASES_FALLBACK_URL,
    checksumsUrl: RELEASES_FALLBACK_URL,
    assets: {},
  };

  if (!releaseJson || typeof releaseJson !== 'object') {
    return base;
  }

  const tag = typeof releaseJson.tag_name === 'string' ? releaseJson.tag_name : '';
  const fallbackUrl = isSafeHttpsUrl(releaseJson.html_url)
    ? releaseJson.html_url
    : RELEASES_FALLBACK_URL;

  const list = Array.isArray(releaseJson.assets) ? releaseJson.assets : [];
  const assets = {};
  let checksumsUrl = fallbackUrl;

  for (const item of list) {
    if (!item || typeof item.name !== 'string' || !isSafeHttpsUrl(item.browser_download_url)) {
      continue;
    }
    const name = item.name;
    const lower = name.toLowerCase();
    const entry = {
      name,
      url: item.browser_download_url,
      sizeLabel: formatBytes(item.size),
    };

    if (lower === 'sha256sums.txt') {
      checksumsUrl = item.browser_download_url;
    } else if (lower.includes('macos') && lower.endsWith('.dmg')) {
      assets['macos-dmg'] = entry;
    } else if (lower.includes('macos') && lower.endsWith('.tar.gz')) {
      assets['macos-tar'] = entry;
    } else if (lower.includes('linux') && lower.includes('arm64') && lower.endsWith('.appimage')) {
      assets['linux-appimage-arm64'] = entry;
    } else if (lower.includes('linux') && lower.includes('arm64') && lower.endsWith('.deb')) {
      assets['linux-deb-arm64'] = entry;
    } else if (lower.includes('linux') && lower.includes('arm64') && lower.endsWith('.tar.gz')) {
      assets['linux-tar-arm64'] = entry;
    } else if (lower.includes('linux') && lower.includes('x86_64') && lower.endsWith('.appimage')) {
      assets['linux-appimage-x64'] = entry;
    } else if (lower.includes('linux') && lower.includes('x86_64') && lower.endsWith('.deb')) {
      assets['linux-deb-x64'] = entry;
    } else if (lower.includes('linux') && lower.includes('x86_64') && lower.endsWith('.tar.gz')) {
      assets['linux-tar-x64'] = entry;
    } else if (lower.includes('windows') && lower.includes('arm64') && lower.endsWith('-setup.exe')) {
      assets['windows-exe-arm64'] = entry;
    } else if (lower.includes('windows') && lower.includes('arm64') && lower.endsWith('.zip')) {
      assets['windows-zip-arm64'] = entry;
    } else if (lower.includes('windows') && lower.includes('x86_64') && lower.endsWith('-setup.exe')) {
      assets['windows-exe-x64'] = entry;
    } else if (lower.includes('windows') && lower.includes('x86_64') && lower.endsWith('.zip')) {
      assets['windows-zip-x64'] = entry;
    }
  }

  return { tag, fallbackUrl, checksumsUrl, assets };
}

// Mirrors core/src/search.blood scoring weights
const START_BONUS = 20;
const BOUNDARY_BONUS = 12;
const CONSECUTIVE_BONUS = 8;
const GAP_PENALTY = 1;

function isWordBoundary(ch) {
  return ch === ' ' || ch === '-' || ch === '_' || ch === '/' || ch === '.';
}

export function fuzzyScore(query, target) {
  const q = String(query || '').trim().toLowerCase();
  if (q.length === 0) return 0;
  const t = String(target || '').toLowerCase();

  let qi = 0;
  let score = 0;
  let prevMatch = -1;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (ti === 0) {
        score += START_BONUS;
      } else if (isWordBoundary(t[ti - 1])) {
        score += BOUNDARY_BONUS;
      }
      if (prevMatch === ti - 1) {
        score += CONSECUTIVE_BONUS;
      } else if (prevMatch >= 0) {
        score -= (ti - prevMatch - 1) * GAP_PENALTY;
      }
      prevMatch = ti;
      qi++;
    }
  }

  return qi === q.length ? score : null;
}

export function clampSplitRatio(ratio) {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.min(0.75, Math.max(0.25, ratio));
}
