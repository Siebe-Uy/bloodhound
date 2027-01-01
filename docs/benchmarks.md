# Bloodhound vs Firefox vs Zen — Benchmarks

> Measured on **2027-01-01** · **Apple M5** (arm64, 32 GB RAM) · **macOS 27.4 (26D5036l)**

## Tested Builds

| Browser | Version | Architecture | App Bundle Size |
| :--- | :--- | :--- | ---: |
| **Bloodhound** | Mozilla Bloodhound 162.0.3 | `arm64` | 298.4 MB |
| **Firefox** | Mozilla Firefox 156.0 | `universal (arm64 + x86_64)` | 506.9 MB |
| **Zen** | Mozilla Zen 1.28b | `universal (arm64 + x86_64)` | 603.2 MB |

## Summary Results

Lower is better for all metrics. Negative percentages indicate Bloodhound uses less time, memory, CPU, or disk space.

| Metric | Bloodhound | Firefox | Zen | Bloodhound vs Firefox | Bloodhound vs Zen |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Cold Startup (First Paint) | 826 ms | 784 ms | 1160 ms | +5.3% | -28.8% |
| Warm Startup (First Paint) | 867 ms | 834 ms | 1096 ms | +4.0% | -20.8% |
| Idle RAM (1 Tab, All Procs) | 1395.2 MB | 1919.5 MB | 3036.6 MB | -27.3% | -54.1% |
| Idle Process Count | 7 | 11 | 12 | -36.4% | -41.7% |
| Idle CPU Overhead | 75.0 ms/s | 115.0 ms/s | 80.0 ms/s | -34.8% | -6.3% |
| Multi-Tab RAM (10 Tabs) | 2278.0 MB | 2847.7 MB | 5707.6 MB | -20.0% | -60.1% |
| Multi-Tab RAM / Tab (10 Tabs) | 227.8 MB | 284.8 MB | 570.8 MB | -20.0% | -60.1% |
| Multi-Tab Load Time (10 Tabs) | 956 ms | 939 ms | 2180 ms | +1.8% | -56.1% |
| In-Page Render (DOM+Canvas+JS) | 28.0 ms | 22.0 ms | 25.0 ms | +27.3% | +12.0% |
| App Bundle Size on Disk* | 298.4 MB | 506.9 MB | 603.2 MB | -41.1% | -50.5% |

\* *Note on bundle size:* Official Firefox and Zen `.app` bundles ship as universal (`arm64` + `x86_64`) binaries, whereas local Bloodhound builds target `arm64` only.

## Methodology

- **Reproducibility:** Run `node scripts/benchmark.mjs --runs 3 --tabs 10 --settle 5`.
- **Isolated Profiles:** Every browser runs with fresh temporary profiles (`-profile <tmp> -no-remote`) and stock out-of-the-box preferences (no custom `user.js` injected).
- **Local Deterministic Server:** All pages are served from `http://127.0.0.1` with zero external network variance. Startup latency measures `spawn()` until the page fires a `navigator.sendBeacon` after `load` + two `requestAnimationFrame` ticks.
- **Full Process-Tree Memory:** RSS and CPU time are summed across the entire browser process tree (main process + Web Content + GPU/RDD/Socket/Utility helpers) via `ps`, taking the median after a 5s settle window.
- **Multi-Tab Workload:** Opens 10 simultaneous tabs, each allocating a deterministic 4 MB `Uint8Array` and rendering a 150-card CSS Grid layout.
- **Iterations:** Startup and in-page render metrics report the median of 3 run(s).
