---
name: Bloodhound Browser Design System
archetype: Precision Instrument
foundation: Stripped Firefox (Gecko) + Blood Core (libbloodhound.dylib)
defaultTheme: dark
colors:
  accent: "#D91F3E"
  accentDarkHover: "#F03656"
  accentLightHover: "#B81430"
  darkCanvas: "#0D0E12"
  darkChrome: "#13151B"
  darkSurface: "#1A1D25"
  darkElevated: "#242834"
  darkTextPrimary: "#F4F4F6"
  darkTextSecondary: "#8E95A8"
  lightCanvas: "#FFFFFF"
  lightChrome: "#F7F7F9"
  lightSurface: "#EFEFF3"
  lightTextPrimary: "#111318"
  lightTextSecondary: "#4B5162"
typography:
  display: "'Space Grotesk', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
  sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
  mono: "'JetBrains Mono', 'SF Mono', ui-monospace, monospace"
radius:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  icon: "22.5%"
grid: "4px"
motion:
  fast: "110ms cubic-bezier(0.16, 1, 0.3, 1)"
  base: "180ms cubic-bezier(0.16, 1, 0.3, 1)"
---

# Design System: Bloodhound Browser

## 1. Visual Theme & Atmosphere

Bloodhound is a **Precision Instrument**: a lean, non-Chromium desktop browser built on stripped Firefox (Gecko) and powered at its core by the **Blood** systems language (`libbloodhound.dylib`).

- **Aesthetic:** Quiet, dense, architectural minimalism in the lineage of Linear, Ghostty, and Swiss grid typography.
- **Chrome Philosophy:** The browser frame disappears so web content owns the viewport. Surfaces are matte, flat, and separated by crisp `1px` hairlines—never heavy drop shadows, glassmorphism, or decorative gradients.
- **Signal Restraint:** Crimson (`#D91F3E`) is a surgical signal reserved for the app mark, active focus rings, active tab/workspace indicators, and primary actions. The chrome itself stays strictly monochromatic (Obsidian in dark mode, Alabaster in light mode).
- **Default Mode:** Dark mode (`#0D0E12` obsidian canvas) with full Light mode (`#FFFFFF` alabaster canvas) parity.

---

## 2. Color Palette & Roles

Canonical CSS custom properties live in [`docs/brand/tokens.css`](./docs/brand/tokens.css).

### Brand Signal (Crimson)
| Role | Token | Hex / Value | Usage |
| :--- | :--- | :--- | :--- |
| Primary Signal | `--bh-crimson-500` | `#D91F3E` | App icon squircle, active tab bar accent, primary CTA fill |
| Dark Hover | `--bh-crimson-400` | `#F03656` | Hover/focus state on dark surfaces |
| Light Hover | `--bh-crimson-600` | `#B81430` | Hover/focus state on light surfaces |
| Soft Tint | `--bh-crimson-soft` | `rgba(217, 31, 62, 0.14)` | Subtle selected badge or active workspace tint |
| Signal Border | `--bh-crimson-border` | `rgba(217, 31, 62, 0.36)` | Focused input rings, active status pill border |

### Dark Theme — Obsidian Precision *(Default)*
| Role | Token | Hex / Value | Contrast vs `#F4F4F6` |
| :--- | :--- | :--- | :--- |
| Level 0 Canvas | `--bh-obsidian-900` | `#0D0E12` | `17.4:1` (AAA) |
| Level 1 Sidebar Chrome | `--bh-obsidian-850` | `#13151B` | `16.2:1` (AAA) |
| Level 2 Active Surface | `--bh-obsidian-800` | `#1A1D25` | `14.6:1` (AAA) |
| Level 3 Hover / Input | `--bh-obsidian-700` | `#242834` | `12.5:1` (AAA) |
| Hairline Border | `--bh-border-subtle` | `rgba(255, 255, 255, 0.08)` | — |
| Strong Border | `--bh-border-strong` | `rgba(255, 255, 255, 0.16)` | — |
| Primary Ink | `--bh-zinc-100` | `#F4F4F6` | — |
| Secondary Ink | `--bh-zinc-400` | `#8E95A8` | `6.1:1` on `#0D0E12` (AA) |

### Light Theme — Crisp Alabaster
| Role | Token | Hex / Value | Contrast vs `#111318` |
| :--- | :--- | :--- | :--- |
| Level 0 Canvas | `--bh-white` | `#FFFFFF` | `18.6:1` (AAA) |
| Level 1 Sidebar Chrome | `--bh-paper-50` | `#F7F7F9` | `17.4:1` (AAA) |
| Level 2 Active Surface | `--bh-paper-100` | `#EFEFF3` | `16.1:1` (AAA) |
| Hairline Border | `--bh-border-subtle` | `rgba(17, 19, 24, 0.09)` | — |
| Strong Border | `--bh-border-strong` | `rgba(17, 19, 24, 0.18)` | — |
| Primary Ink | `--bh-ink-900` | `#111318` | — |
| Secondary Ink | `--bh-ink-600` | `#4B5162` | `7.8:1` on `#FFFFFF` (AAA) |

### Semantic Status
- **Success / Active:** `#10B981`
- **Warning / Memory Pressure:** `#F59E0B`
- **Error / Crash:** `#EF4444`
- **Info / Sync:** `#3B82F6`

---

## 3. Typography Rules

All UI chrome stacks include native system fallbacks so the browser renders with zero font-load latency.

| Role | Family | Size | Weight | Tracking | Line Height | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Display / Wordmark | `Space Grotesk` | `24px–36px` | `600–700` | `-0.035em` | `1.12` | Brand wordmark, `about:bloodhound` headers |
| Section Title | `Space Grotesk` | `18px` | `600` | `-0.02em` | `1.25` | Settings groups, modal titles |
| Body / Prose | `Inter` | `15px` | `400` | `-0.01em` | `1.55` | Preferences descriptions, dialogs |
| Compact UI | `Inter` | `13px` | `400 / 500` | `-0.01em` | `1.35` | Sidebar tabs, menus, workspace labels |
| Micro Label | `Inter` | `12px` | `500` | `0` | `1.2` | Pinned tab tooltips, section dividers |
| Technical / Mono | `JetBrains Mono` | `12px–13px` | `400 / 500` | `0` | `1.4` | URL bar, keyboard shortcuts, RSS / tab-suspender readouts |

---

## 4. Component Stylings

### Single-Toolbar Vertical Sidebar
- **Container:** Background `--bh-bg-chrome`, right hairline `1px solid var(--bh-border-subtle)`. Default width `240px` (compact range `200px–300px`).
- **URL Bar (Inside Sidebar):** Height `32px`, background `--bh-bg-canvas`, border `1px solid var(--bh-border-subtle)`, radius `6px`, font `JetBrains Mono` `12.5px`. Focused state switches border to `--bh-accent` with `0 0 0 2px var(--bh-crimson-soft)`.
- **Essentials Strip:** Compact horizontal grid of square `36×36px` icon tiles (`radius: 8px`) anchored at the top of the sidebar above workspace tabs. Active tile gets `--bh-bg-surface` fill + `1px solid var(--bh-border-strong)`.
- **Vertical Tabs:** Height `32px`, horizontal padding `8px`, radius `6px`, gap `8px`.
  - *Default:* Transparent fill, `--bh-text-secondary` text.
  - *Hover:* `--bh-bg-surface` fill, `--bh-text-primary` text (`110ms`).
  - *Active:* `--bh-bg-surface` fill, `--bh-text-primary` text (`500` weight), and a `2px` vertical crimson indicator bar (`--bh-accent`) on the left edge.
  - *Suspended (Discarded by Blood Scheduler):* `55%` opacity icon & text so idle tabs are recognizable without visual clutter.
- **Workspace Switcher:** Anchored at the bottom of the sidebar. Compact icon/label pills (`28px` height, `6px` radius) with subtle container color dot.
- **Split View Dividers:** `1px` hairline (`--bh-border-subtle`) between up to 4 `<browser>` panes; expands to `2px` `--bh-accent` on drag hover.

### Buttons & Controls
- **Primary Button:** Background `--bh-accent`, text `#FFFFFF`, radius `6px`, padding `7px 14px`, weight `500`. Hover shifts to `--bh-accent-hover`.
- **Secondary / Ghost Button:** Background `transparent`, border `1px solid var(--bh-border-strong)`, text `--bh-text-primary`, radius `6px`. Hover shifts background to `--bh-bg-elevated`.
- **Toolbar Icon Button:** `28×28px`, radius `6px`, icon `15px` stroke `1.5px`. Hover fill `--bh-bg-elevated`.

### Brand Assets
- Primary App Icon: [`assets/brand/bloodhound-app-icon.svg`](./assets/brand/bloodhound-app-icon.svg) (`#D91F3E` squircle, `#0D0E12` negative-space hound cutout)
- Transparent Negative-Space Mark: [`assets/brand/bloodhound-logo.svg`](./assets/brand/bloodhound-logo.svg)
- Monochrome Toolbar Glyph: [`assets/brand/bloodhound-logo-mono.svg`](./assets/brand/bloodhound-logo-mono.svg)
- Horizontal Wordmark: [`assets/brand/bloodhound-wordmark.svg`](./assets/brand/bloodhound-wordmark.svg)

---

## 5. Layout Principles

- **4px Base Grid:** Every margin, padding, gap, and icon frame is a multiple of `4px` (`4, 8, 12, 16, 24, 32`).
- **Content-First Ratio:** Chrome stays compact so web content gets maximum pixels; compact auto-hide mode collapses the sidebar completely until edge-hover or shortcut.
- **Flat Split-View Geometry:** Up to 4 side-by-side panes separated strictly by `1px` hairlines—no nested frames or thick bezels.
- **Logo Clearspace:** Maintain at least `25%` of the squircle width as unobstructed clearspace around the Bloodhound mark. Minimum legible size is `16×16px`.

---

## 6. Depth & Elevation

Bloodhound avoids heavy blur and drop shadows in favor of **tonal stepping + 1px hairlines**:

| Level | Surface | Dark Fill | Light Fill | Border / Shadow |
| :--- | :--- | :--- | :--- | :--- |
| Level 0 | Viewport / Canvas | `#0D0E12` | `#FFFFFF` | None |
| Level 1 | Sidebar / Toolbar Chrome | `#13151B` | `#F7F7F9` | `1px solid var(--bh-border-subtle)` |
| Level 2 | Active Tab / Card / Tile | `#1A1D25` | `#EFEFF3` | `1px solid var(--bh-border-subtle)` |
| Level 3 | Popovers / Extension Panels / Command Palette | `#1A1D25` | `#FFFFFF` | `1px solid var(--bh-border-strong)` + `0 12px 32px rgba(0,0,0,0.45)` (dark) / `rgba(17,19,24,0.12)` (light) |

---

## 7. Do's and Don'ts

### Do
- Use `--bh-obsidian-*` / `--bh-paper-*` tonal steps and `1px` hairlines to establish hierarchy.
- Keep crimson (`#D91F3E`) strictly as a focal signal (active state, focus ring, primary button, brand mark).
- Use `JetBrains Mono` for URLs, shortcuts, and real Blood runtime metrics.
- Keep transitions fast (`110ms`–`180ms`) with `cubic-bezier(0.16, 1, 0.3, 1)`.

### Don't
- **No AI-slop decoration:** Never add radial crimson glows, decorative grid patterns, diagonal speed lines, fake status pill clusters, or neon borders.
- **No heavy visual effects:** Never use acrylic/vibrancy blur, animated gradients, or glassmorphic chrome (explicit v1 non-goal).
- **No bouncy animations:** Never use spring/overshoot curves in browser chrome.
- **No logo distortion:** Never mirror, rotate, add drop shadows to, or apply gradients to the Negative-Space Crimson hound mark.

---

## 8. Responsive & Adaptive Behavior

- **Dark / Light Parity:** All chrome CSS must read semantic tokens (`--bh-bg-*`, `--bh-text-*`, `--bh-border-*`) from `docs/brand/tokens.css` rather than hardcoded hex values so switching `[data-theme="dark"]` / `[data-theme="light"]` works automatically.
- **Compact Sidebar Mode:** When auto-hide is enabled, the sidebar slides cleanly over the viewport edge (`180ms`) at Level 3 elevation without reflowing the active `<browser>` pane.
- **Small Icon Scaling:** At `16px–24px` (favicon / pinned tab / toolbar), use `bloodhound-app-icon.svg` or `bloodhound-logo-mono.svg`—never the horizontal wordmark.

---

## 9. Agent Prompt Guide

When using `agy` CLI or any coding agent to build or modify Bloodhound UI, chrome patches, or documentation, reference this file directly:

> **System / Task Instruction Snippet:**
> *"Follow `DESIGN.md` and import tokens from `docs/brand/tokens.css`. Use Obsidian dark mode (`#0D0E12` canvas, `#13151B` sidebar chrome, `#1A1D25` active surfaces, `#F4F4F6` primary text, `#8E95A8` muted text) with `#D91F3E` crimson strictly for active indicators, focus rings, and primary actions. Use `1px` hairline borders, `4px` spacing grid, `6px` control radii, `110ms` ease-out transitions, and zero decorative glows, gradients, or acrylic blur."*

### Quick Token Reference
- **Canvas:** `#0D0E12` (dark) / `#FFFFFF` (light)
- **Chrome:** `#13151B` (dark) / `#F7F7F9` (light)
- **Surface:** `#1A1D25` (dark) / `#EFEFF3` (light)
- **Accent:** `#D91F3E` (`#F03656` dark hover / `#B81430` light hover)
- **Text:** `#F4F4F6` / `#8E95A8` (dark) · `#111318` / `#4B5162` (light)
- **Fonts:** `Space Grotesk` (display) · `Inter` (UI) · `JetBrains Mono` (URL / telemetry)
