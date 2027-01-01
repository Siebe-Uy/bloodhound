# Bloodhound Browser — House Style Guide

> **Identity:** Precision Instrument — fast, stripped-down, engineered for speed and low overhead.  
> **Foundation:** Stripped Firefox (Gecko) runtime with an in-process **Blood** core (`libbloodhound.dylib`) and Zen-inspired single-toolbar vertical sidebar.

---

## 1. Logo System

The Bloodhound mark is a **Negative-Space Crimson Squircle**: a geometric crimson badge (`#D91F3E`) with a razor-sharp hound silhouette sliced cleanly from the bottom-left edge.

### Asset Variants
| File | Use Case |
| :--- | :--- |
| `assets/brand/bloodhound-app-icon.svg` | Desktop app icon (macOS dock, Windows taskbar, Linux launcher, splash screens). Uses `#0D0E12` obsidian cutout so it holds full contrast on any wallpaper. |
| `assets/brand/bloodhound-logo.svg` | Web headers, favicons, and dark/light cards. Uses a true transparent negative-space cutout via SVG mask. |
| `assets/brand/bloodhound-logo-mono.svg` | Browser UI chrome, monochrome toolbars, watermarks, and single-color print (`fill="currentColor"`). |
| `assets/brand/bloodhound-wordmark.svg` | Horizontal brand lockup for docs, README, and landing pages. |
| `assets/brand/bloodhound-readme-banner-dark.svg` | 1280×360 GitHub README banner (Dark mode). |
| `assets/brand/bloodhound-readme-banner-light.svg` | 1280×360 GitHub README banner (Light mode). |

### Clearspace & Minimum Sizes
- **Clearspace:** Maintain at least `25%` of the icon's width on all four sides.
- **Minimum digital size:** `16 × 16 px` (favicon / pinned tab). The silhouette's bold negative-space geometry is specifically tuned to remain legible at `16px`.
- **Corner radius:** Always preserve the `22.5%` squircle radius (`rx="112"` on a `480×480` badge).

### Logo Don'ts
- Do not add drop shadows, outer glows, bevels, or gradients to the crimson squircle.
- Do not rotate, skew, or mirror the hound (it always faces **right / forward** to convey velocity).
- Do not place the crimson mark directly on a red or high-saturation background—switch to `bloodhound-logo-mono.svg` in `#FFFFFF` or `#0D0E12`.

---

## 2. Color System

All colors are defined as CSS custom properties in [`tokens.css`](./tokens.css). Bloodhound defaults to **Obsidian Dark Mode** with a crisp **Alabaster Light Mode** counterpart.

### Brand Accent (Restrained Signal)
Use crimson sparingly—for the app mark, active focus rings, active workspace/tab indicators, primary CTAs, and Blood runtime highlights. Never flood entire panels with crimson.

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bh-crimson-500` | `#D91F3E` | Primary logo fill, active tab indicator, primary CTA |
| `--bh-crimson-400` | `#F03656` | Dark-mode hover & focus highlight |
| `--bh-crimson-600` | `#B81430` | Light-mode hover & pressed state |
| `--bh-crimson-soft` | `rgba(217, 31, 62, 0.14)` | Subtle selection tint & telemetry pill background |

### Dark Mode — Obsidian Precision *(Default)*
| Token | Hex | Role | Contrast vs `#F4F4F6` |
| :--- | :--- | :--- | :--- |
| `--bh-obsidian-900` | `#0D0E12` | Primary canvas & logo cutout | `17.4:1` (AAA) |
| `--bh-obsidian-850` | `#13151B` | Browser chrome & toolbar | `16.2:1` (AAA) |
| `--bh-obsidian-800` | `#1A1D25` | Active tab, cards, popovers | `14.6:1` (AAA) |
| `--bh-obsidian-700` | `#242834` | Hover surfaces & URL bar fill | `12.5:1` (AAA) |
| `--bh-zinc-100` | `#F4F4F6` | Primary text | — |
| `--bh-zinc-400` | `#8E95A8` | Secondary / muted labels | `6.1:1` on `#0D0E12` (AA) |

### Light Mode — Crisp Alabaster
| Token | Hex | Role | Contrast vs `#111318` |
| :--- | :--- | :--- | :--- |
| `--bh-white` | `#FFFFFF` | Primary canvas & active tab | `18.6:1` (AAA) |
| `--bh-paper-50` | `#F7F7F9` | Browser chrome & toolbar | `17.4:1` (AAA) |
| `--bh-paper-100` | `#EFEFF3` | Recessed tab strip & URL bar | `16.1:1` (AAA) |
| `--bh-ink-900` | `#111318` | Primary text | — |
| `--bh-ink-600` | `#4B5162` | Secondary / muted labels | `7.8:1` on `#FFFFFF` (AAA) |

---

## 3. Typography

| Role | Font Family | Weight | Tracking | Use Case |
| :--- | :--- | :--- | :--- | :--- |
| **Display / Wordmark** | `Space Grotesk` | `600` | `-0.03em` | Brand wordmark, hero titles, settings page headers |
| **UI & Body** | `Inter` | `400` / `500` | `-0.01em` | Tabs, menus, bookmarks, settings prose |
| **Technical / Mono** | `JetBrains Mono` | `400` / `500` | `0` | URL bar domain/path, Blood memory/suspender badges, DevTools, shortcuts |

> **System Fallbacks:** All stacks fall back cleanly to `-apple-system, BlinkMacSystemFont, 'Segoe UI'` and `'SF Mono', ui-monospace` so native browser chrome renders instantaneously with zero font-load flicker.

---

## 4. Browser Chrome & UI Craft

- **4px Grid:** All padding, gaps, and icon boxes snap to multiples of `4px` (`4, 8, 12, 16, 24`).
- **Crisp Borders over Heavy Shadows:** Separate chrome layers with `1px` hairlines (`rgba(255,255,255,0.08)` dark / `rgba(17,19,24,0.09)` light) rather than heavy drop shadows.
- **Snappy Motion:** `110ms` for hover/tab switches, `180ms` for panels/popovers using `cubic-bezier(0.16, 1, 0.3, 1)`. No bouncy springs.
- **Single-Toolbar Sidebar Density:** Keep sidebar controls, Essentials strip, workspace switcher, and split-view dividers crisp and compact so web content owns the viewport.
- **Blood Telemetry Accent:** Surface tab-suspender / RSS memory readouts in `JetBrains Mono` at `12px` with a subtle crimson dot or status indicator—informative, never noisy.

---

## 5. Voice & Tone

- **Direct & Measured:** Say what Bloodhound does in plain technical terms. Avoid marketing hyperbole ("blazingly fast!", "revolutionary!").
- **Evidence-First:** Lead with concrete numbers (`118 MB RAM`, `4.2 ms cold paint`, `Blood-powered Firefox`) rather than vague adjectives.
- **Calm Confidence:** Built like a precision instrument—quiet until you need it.
