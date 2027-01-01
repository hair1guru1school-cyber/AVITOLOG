# Apple Glass — interface skin, version 2

An opt-in style layer for the established AVITOBO$$ UI. The existing **Settings → Main menu → Skins → Apple Glass** selection remains per profile in the existing preference storage. Classic remains the default and is the immediate rollback: selecting it removes the root skin scope. No database, production account, or client record changes.

## Audit and coverage

- Main shell and navigation: `index.html`, `main-menu-settings.js`, `apple-glass-nav.js`, `light-theme.css`. The new CSS root attribute is `html[data-app-skin=apple-glass]`; `classic` does not match these rules.
- CRM and client: actual `goal-*`, `crm-*`, `analytics-project-*`, `client-*` components in `goals.js`, `main.js`, and existing light theme maps. Neutral panels, readable editing controls, and status-pill shapes; no stage colors overwritten.
- Projects: existing sticky table/calendar and `projects-*`, `cal-*`, `proj-*` classes. The table grid, paint ranges, inline status colors, deadlines, selection and drag state remain controlled by the original app.
- Cash: `assets-*` panels, chart chrome and neutral controls. Paid/unpaid, team/personal, split and positive/negative distinctions retain original semantics.
- Tasks: existing `tasks-board-v2` tokens, `tasks-col`, task cards and dialog shapes. Independent column tint and emoji pattern remain available.
- ADS: existing `ads-dashboard` and `ads-daily-layout` tokens and surfaces. Series colors, monetary values and chart computations are not changed.
- Diary: existing native AVITO-only journal from PR #7, no query or row changes in this PR.
- Accounts and Protection: existing cross-origin module wrappers and their own page markup. The skin-only bridge allows only exact known parent origins, exact approved module paths, parent source, and a two-field `{type:'avitolog:skin:set',value:'classic'|'apple-glass'}` payload. No user IDs, sessions, credentials, business data, or other state transmitted. Standalone pages do not infer owner settings; the embedded pages inherit the current verified parent choice. The custom domain currently shows a hosting placeholder, so authenticated live module rendering cannot be asserted from the preview.

Color variables have separate light/dark palettes. Focus states are keyboard-visible; controls remain in normal flow; no width changes to project calendar cells or hide/show changes. Print document/paper styles and photo content are not targeted. The visual preview uses synthetic demonstration values, clearly labeled, never posted to production.

## Verification

- `PLAYWRIGHT_PATH=... CHROMIUM_PATH=... node --test backend/test/apple-glass-app.test.cjs`: nine representative component screens desktop/mobile, verified root scope and per-profile selection/reload, Classic rollback, preserved unsaved form values and filters, unchanged active calendar cell color, light/dark palette and secure frame messaging (untrusted sender rejected). This is a local fixture of actual component classes, not an authenticated production session.
- Existing `backend/test/apple-glass-nav.test.cjs` and `backend/test/work-journal-ui.test.cjs` regression harnesses remain green.
- `node --test backend/test/main-menu-settings.test.js`: any existing baseline failure should be reported separately, unrelated to the skin.

Deploy only through existing GitHub Pages after owner approval. To remove the release entirely, revert its dedicated merge. No migration or DNS changes are needed.
