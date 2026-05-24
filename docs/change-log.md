# Change Log

This file tracks the major frontend and PWA changes made during the current development session.

## 2026-05-24

### Responsive Mobile Layout Hotfixes
- Added global viewport guardrails in `src/public/css/style.css` to enforce:
  - `width: 100%`
  - `max-width: 100vw`
  - `overflow-x: hidden`
  - `box-sizing: border-box`
  - `padding: 12px`
- Converted key component containers to mobile-first flex column layouts:
  - `.controls-wrapper`
  - `.form-group-row`
  - `.header-actions`
  - `.card-header`
  - `.kpi-card`
  - `.tx-item`
  - `.pwa-install-content`
  - `.pwa-install-actions`
  - `.doc-card`
- Added `@media (min-width: 768px)` rules to restore row layouts on wider screens.
- Applied fluid currency typography using `font-size: clamp(1.5rem, 6vw, 2.2rem)`.
- Ensured all inputs, selects, and buttons use `width: 100%`, `max-width: 100%`, and `box-sizing: border-box`.
- Updated ledger and transaction containers for horizontal scrolling:
  - `.table-container`
  - `.ledger-table-desktop-wrapper`
  - `.tx-list-container`
  - Added `overflow-x: auto` and `-webkit-overflow-scrolling: touch`.
- Removed table minimum width forcing overflow by setting `.ledger-table { min-width: auto; }`.

### PWA Install Banner Behavior
- Updated `src/public/js/app.js` to manage the install banner correctly:
  - stores the `beforeinstallprompt` event
  - shows banner on mobile when app is not installed
  - hides banner after successful install
  - persists dismissal state into `sessionStorage`
  - includes fallback messaging for iOS install flow
- Added standalone detection support using `window.matchMedia('(display-mode: standalone)')` and `navigator.standalone`.

### Documentation
- Created this `docs/change-log.md` file.
- Added a README pointer to this changelog for quick access.
