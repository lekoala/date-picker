# Testing

## Fast loop

```bash
bun run test:syntax
bun run typecheck
bun run test
```

Pure date math, locale parsing and model transitions belong in `test/unit` and must remain DOM-free. The entry mask (`date-mask.js`) is pure too: its digit/caret projection is tested in `test/unit/mask.test.js` rather than through the browser.

## Browser loop

```bash
bun run test:browser
```

Chromium covers the fast interaction loop. Before release:

```bash
bun run test:browser:all
```

runs desktop Chromium, Firefox and WebKit, plus a focused WebKit suite using Playwright's iPhone 15 profile. The mobile suite uses touch to open, select and dismiss the popup and checks positioning after scroll and viewport resize. This emulation leaves real Safari, virtual-keyboard and VoiceOver checks on the manual checklist.

For the accessibility-adjacent browser subset used by the AT checklist:

```bash
bun run test:browser:accessibility
```

This runs the focused picker/calendar/focus/form/surface/host-focus specs across the configured desktop projects, including the forced-colors regression check in `calendar.spec.js` and the host-stylesheet focus ownership contract in `host-focus.spec.js`.
The forced-colors style assertion follows the Chromium capture pipeline, so it is intentionally skipped on Firefox and WebKit.

## What belongs in browser tests

Browser tests should cover behavior that cannot be trusted to a DOM shim:

- Popover open/close;
- focus movement and roving tabindex;
- real keyboard events;
- month/year selects;
- form submission shape;
- floating placement staying in the viewport;
- outside pointer close;
- source cancellation;
- range validation;
- manual entry: separator insertion, separator deletion, paste/complete-value normalization, IME composition, `aria-invalid` after commit (`test/browser/input-entry.spec.js`);
- forced-colors/zoom smoke cases.

Control-label assertions read the element's effective `messages` dictionary instead of a literal translation: `locale` drives `Intl` formatting only, so a demo language change must never fail a behavior test (`test/browser/calendar.spec.js`, `range.spec.js`).

## Transition harness

`test/browser/lifecycle.spec.js` is the controlled-promise matrix: an operation suspends on a source promise, a newer state change lands, then the old operation settles. Each case asserts canonical value, visible text, hidden ISO and events (plus validity for constraint cases). Extend this matrix instead of adding another one-off regression spec for a lifecycle guard.

## Evidence bar

A test for a defect fails before the fix. A finding states the violated invariant, a reproducible scenario reachable through supported usage, the concrete impact, and the failure mode. Unsupported usage (`ARCHITECTURE.md` §11.3) is closed by "do not do that" or "disconnect and reconnect", and the complexity budget in `AGENTS.md` applies. An audit or review that finds no actionable defect is a valid outcome.

## Core invariants

Keep explicit tests for these regressions:

1. `value`, `display` and `focusedDate` are independent.
2. Month/year navigation never selects.
3. Arrow navigation never selects.
4. `dateactivate` is the only user activation seam.
5. `selection="none"` never mutates `value`.
6. `getMonthWeeks()` never pads.
7. `fixed-weeks` renders 42 day cells.
8. Outside-month cells can activate.
9. Source navigation aborts stale loads.
10. Typed and clicked dates resolve the same disabled state.
11. Start/end linkage never silently changes sibling values.
12. Exactly one grid cell has `tabindex="0"`.
13. A failed or cancelled source load never authorizes activation or validation.

## CI

The included workflow uses the Bun version pinned by `packageManager` in `package.json` (1.5.0) and runs static checks/unit tests before Playwright.

`bun.lock` is committed. Keep installs frozen in CI (`bun install --frozen-lockfile`) so dependency resolution stays deterministic. Regenerate the lock with `bun install` when the manifest changes and commit it in the same change.
