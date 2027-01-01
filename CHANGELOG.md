# Changelog

## 0.8.1 — 2027-01-01

### Changed

- `@lekoala/floating` is updated to 0.3.2, with exact-fit and resize-tracking positioning fixes.

### Fixed

- A reopened picker popup clears the previous `--available-height` before measuring, so it can use the side that now has more room.
- A calendar activation acting on a range left inverted by typing can no longer keep or create that inversion. A start-side pick past the inverted end is refused unchanged; picking a date consistent with the bound order repairs the pair.
- A calendar activation that does not move a range bound no longer reassigns range-order validation to that bound.

## 0.8.0 — 2026-12-26

### Added

- The mini-calendar demo slides the month under the weekday headings to show only the focused week. It collapses instantly with reduced motion. The integration guide also shows how to navigate an optional `@lekoala/slot-picker` from a date.
- Inline calendars with `show-week-numbers` can opt into `week-actions`. Click a number or press F2 from a day and then Enter or Space to emit `weekactivate` with the ISO week, week year and full date interval. The demo highlights that interval without selecting a day.
- Calendar headers and days expose `data-weekday` and `data-weekend` for styling. Set `--dp-weekend-color` to tint Saturdays and Sundays in inline calendars and picker popups.

### Changed

- The collapsed mini-calendar demo follows external agenda navigation when focus is outside the mini calendar.
- Calendars with ISO week numbers now share the available width equally across all eight columns.
- Calendar rows now default to zero spacing. Hover and single-date selection fills are inset by 2px, keeping the full 44px target and continuous range bands. Set `--dp-row-gap: 0.375rem` to restore the previous row spacing.
- The border marking today is now 2px wide instead of 1px, except in forced colors.
- The mini-calendar demo shades weekends continuously across weeks using `data-weekend`.
- Tooling updated to Bun 1.5.0.
- `dist/date-picker.min.css` and the CSS embedded in the standalone bundle now use Bun's grammar-aware CSS minifier. Modern syntax is preserved and the minified CSS is about 5% smaller for the same source.

### Fixed

- Changing `min`/`max`, `dateState`, `isDateDisabled` or `source` revalidates the current state without committing a draft still being edited; the configuration propagation is limited to the property that changed. Assigning a new picker `source` still loads the months of dates already committed, so a date it refuses blocks submission even outside the displayed month.
- Assigning the same `source` identity no longer invalidates its loaded availability ranges; `refreshSource()` remains the explicit reload path.
- A cancelled form reset restores nothing even when cancellation happens during a real reset-button activation, and a `value`/`range` assigned in a reset listener or after `form.reset()` is reapplied rather than overwritten by the deferred restore.
- Form reset is followed in the form's shadow root; resets made before the same deferred restoration are finalized as one period, so a cancelled reset cannot erase an accepted reset or the failure information of a pending draft.
- Business validity learned while a fieldset is disabled is kept on the field, so re-enabling the fieldset cannot submit a date the rules already refuse.

## 0.7.0 — 2026-12-12

### Changed (breaking)

Contract 0.7 (`docs/ARCHITECTURE.md` §11): commits are synchronous and loading source data is the only asynchronous work.

- `calendar.activateDate()` is synchronous and returns a boolean; awaiting it still works. With a `source`, a day whose month is not loaded yet is not activated and emits nothing (no `dateinvalid`, no deferred activation): load it first with `await calendar.ensureDate(date)`. Dates of months already loaded stay selectable while another month loads.
- A click or Enter/Space on a day whose month is not loaded requests that month again, which is how a user retries after a failed load. The pick itself is never replayed when the load ends.
- The picker commits a calendar pick synchronously, right after `dateactivate` has finished dispatching, instead of in a microtask. A `preventDefault()` from any listener, ancestors included, is still respected.
- Writing `value`/`range` from a `dateactivate` listener is unsupported and no longer detected: cancel with `preventDefault()`, or assign from a notification (`datechange`, `change`, `valuechange`, `rangechange`). A listener that disconnects the calendar, even if it reconnects it, ends the activation.
- Typed commits are synchronous. With a `source`, a typed date whose month is not loaded yet is **pending**: it keeps its text, submits no ISO and reports the new `messages.checkingDate` key (all 17 dictionaries ship it), without `aria-invalid`. The commit requests the month; when the load ends, the field revalidates its *current* text. A failed load turns it invalid with `unavailableDate` and is not retried automatically: the next commit tries again.
- A source load no longer commits a draft the user is still editing. Previously the post-load revalidation committed every visible text.
- `min`/`max`, `dateState` and `isDateDisabled` refuse a typed date at once, without waiting for a source load. The calendar still shows the typed date's month, which loads that month for display.
- Application values are trusted: an initial value, a value restored by reset or a programmatic `value`/`range` keeps its hidden ISO while its month loads, and also when the source then refuses it (the field reports `unavailableDate` and `aria-invalid`, which blocks native submission). Previously `validate()` re-committed untouched values and emptied the ISO of a refused one; it now commits only what the user edited.
- `validate()` waits for every date still unknown, one month at a time (both bounds in range mode), then revalidates the current state. A field disabled meanwhile is skipped, and re-enabling it re-reads the current state.
- The date input's `name` and `form` are read once at connect and moved to the hidden field; only `disabled` and `readonly` are observed afterwards. Renaming the input, clearing its name or changing its `form` while enhanced is unsupported: disconnect, change it, reconnect.
- Range bounds must belong to the same form. A pair split across two forms is detected at connect: the picker warns and leaves both inputs native. A reset of that form restores the whole pair.
- Writing `input.value` directly on an enhanced date input is unsupported: the visible text belongs to the user, and a value is assigned through `value`/`range`. An unparsable authored `value` is kept at connect as a draft that the next commit or `validate()` reads.
- While enhanced, the picker exclusively owns custom validity and `aria-invalid` on its date inputs, from connect: an `aria-invalid` present in the HTML is replaced by the picker's own state (render a server error as a message linked through `aria-describedby`). Teardown clears both unconditionally, so an application message set on an enhanced input does not survive a disconnect.
- The app-owned endpoint drag recipe (`docs/CALENDAR-INTEGRATION.md`) drops its gesture generation and post-`await` range check: with a synchronous `activateDate()`, nothing can change the range between the check and the write.
- Component internals are JavaScript private members (`#name`). The undocumented `_`-prefixed fields and methods of `<date-calendar>`, `<date-picker>` and the entry mask are no longer reachable from outside, and the published `DateMask` declaration no longer lists them. The browser floor is unchanged: private methods (Chrome 84, Firefox 90, Safari 15) predate the CSS features the calendar already requires.

### Fixed

- Range validation checks whether the second month still needs loading after the first request settles. Changing the day within that month keeps the request. Replacing the range skips obsolete months so they cannot cancel the newly opened month's load.
- Retyping a committed date that availability rules refuse keeps native submission blocked.
- Form reset rechecks validity using currently available data and sets the displayed month before `valuechange` or `rangechange`, so a listener can choose another month. A pending source load can still change validity when it finishes.
- Changing `month-format` leaves the current draft uncommitted.
- Reselecting a range bound's existing date replaces an invalid draft and restores the hidden ISO without emitting a redundant `rangechange`.
- Changing `min` or `max` across months keeps the keyboard target in the displayed grid with one tab stop.
- Navigating to a month while `ensureDate()` loads it now updates the visible cells and their accessible names when the load finishes.
- Clicking an outside-month day preserves focus moved by a `datechange` listener.
- Connecting a single picker adopts its initial value without dispatching `valuechange`, as range mode adopts its pair without `rangechange`; removing and reinserting a picker no longer reports its unchanged value.
- A value cleared while detached (`value = ""` or `value=""`) is adopted on reconnect, instead of the input text the native field still shows restoring the previous date. A detached picker writes a clear as `value=""`, and an explicitly empty `value` attribute takes precedence over the input text.
- `validate()` no longer moves a range order error to the end bound: it stays on the bound modified last.
- A generated `inputmode="numeric"` is removed when the locale changes to a format without an entry mask; an authored `inputmode` is never touched.
- On a detached `<date-picker>`, `value` reads the `value` attribute, so an attribute written while detached is what `value` returns and what the next connection adopts. It previously returned the last property assignment until reconnection.
- A `messages` change (instance or global defaults) re-translates the picker's validity messages without committing a draft the user is still typing. It previously ran `validate()`, which committed and announced the draft.
- A range bound that is both refused by the source and inverted reports its own availability error rather than the order error: a field's own error always comes first.
- In range mode, reopening the popup with `show()` (no endpoint) after a first pick resumes on the bound the workflow moved to (end), like the focus restore on close, instead of the last focused bound.
- A source load ending while the user types in the calendar's year field no longer overwrites the typed text: a load only repaints the days.
- Picker notifications are final: a calendar pick closes the popup before `valuechange`/`rangechange` and the synthetic `input`/`change`/`close` are dispatched, so a listener sees the popup in its final state and can reopen it. The deferred focus restore no longer takes back a focus a listener moved elsewhere (for example to the next field). A typed range commit settles the order validity before `rangechange`. A value or range assigned by a `close` listener is the last `valuechange`/`rangechange`: the pick's own notification is dropped once superseded.
- The forced-colors `GrayText` of an unavailable month button applies only to the default skin: author navigation classes keep their own colour (D7).
- Next/Previous are unavailable when the target month cannot be rendered (a Monday-first December 9999 clamps back to November), instead of being announced as available and doing nothing.
- The range preview no longer projects a band onto a day whose month is still loading: it uses the same availability decision as the pick, which ignores such a day.
- The previous/next month buttons no longer drop keyboard focus on `<body>` when they reach `min`/`max`: they use `aria-disabled` instead of native `disabled`, stay focusable and announced as unavailable, and ignore Enter, Space and clicks. `previousMonth()`/`nextMonth()` share the same rule, so a call at the bound no longer moves `focusedDate`.
- Teardown gives the date input back its connect-time `name` and clears the component's custom validity, `aria-invalid`, generated `placeholder` and `inputmode`, returning a working native field.
- A typed commit never writes into a disabled or readonly field; `validate()` still applies on readonly fields but never on a disabled one.
- A cancelled form reset restores nothing in range mode.
- Clicking an outside-month day on a standalone `<date-calendar>` now renders the navigated month coherently (heading, display, selection and the single roving tab stop agree), including when the activation is cancelled.
- Arrow/Page keys at the canonical edges (`0001-01-01`, `9999-12-31`) are consumed without throwing, and a clamped `display` set by attribute is reflected back to the attribute.
- The Intl date adapter now pads years below 1000 to four digits in the locale's digits, so every canonical year round-trips through `format`/`parse`; the parser still requires a four-digit year.
- A resolved but malformed source payload (non-object, or a non-object `dates` member) fails closed like a failed load instead of authorizing dates; entries keyed by invalid dates are skipped during normalization.
- `dates.daysInMonth` rejects out-of-range components with a `RangeError` instead of answering silently.
- `<date-calendar>` paints the new selection before dispatching `datechange`/`change`, so a value assigned by a listener during those events is the final painted selection instead of being overpainted by the activation.
- Generated `placeholder`/`inputmode` ownership markers are dropped at disconnect, so authored values set while detached survive a reconnect.

### Changed

- `<date-calendar>` keeps its DOM: the live heading, the header controls and the grid table are built once, day cells are rebuilt only when the grid's rows change (another month, week count or week-number column), and value, focus, band and preview updates patch only the attributes that changed, without calling `renderDay` again. Focus on the month select, year input and month buttons survives every render. The rendered anatomy stays internal (D3).
- The internal range state machine is now pure functions (`projectRange`, `previewRange`, `displayableRange` in `date-range.js`) over the pair held by the two fields, and `DateRangeController` is removed. Neither was ever exported by the package entry.
- Distribution hygiene: generated declarations no longer ship the orphaned `session.d.ts`, the unreachable `dateParts` export is removed, and the unused `temporal-polyfill` dev dependency is dropped (the demo calendar bundle carries its own).
- The CSS minifier is now string-aware (quoted `content`/`url()` values survive verbatim), and the manifest/type generators fail loudly when their expected source shapes stop matching.

### Docs

- Added `docs/MIGRATING_FROM_VANILLA_CALENDAR_PRO.md`, covering component selection, option mapping, availability rules, ranges, time companions, scheduler integration and the migration checklist, linked from the README docs list.

## 0.6.4 — 2026-11-27

### Fixed

- In browsers without the native Popover API, including Safari 16, single and range date pickers leave their original inputs editable and preserve native form validation and submission. The calendar trigger is omitted and inline calendars remain available.
- A single picker's `validate()` checks its authored date input even when the picker has not been enhanced, so an empty required input is reported invalid.
- The picker popup includes its padding and border in the available height, so it stays inside a short viewport.

## 0.6.3 — 2026-11-23

### Fixed

- `.dp-grid` no longer adds a `--dp-row-gap` above the weekday row and below the last week: the panel's bottom air matches its top, and the header gap is exactly `--dp-header-block-gap`.

## 0.6.2 — 2026-11-13

### Added

- `placement` attribute/property for the picker popup, including `bottom-end` for alignment with an end-of-field trigger. Changes while open apply on the next opening.

### Changed

- Single-mode popups anchor to the date field including its overlaid trigger, excluding time companions.
- Popup placement now defaults to `bottom-end` to keep the calendar near the trigger on wide fields. Use `placement="bottom-start"` to retain the previous alignment.

## 0.6.1 — 2026-10-29

### Added

- Locale entry formatting in `<date-picker>`: typing digits inserts the `Intl` separator (`29102026` → `29/10/2026`), the logical caret position is preserved, and deleting a separator removes the digit it separates. A complete draft is normalized by the existing parser whatever shape it was typed or pasted in (`2/9/2026`, `29-10-2026`, `29.10.2026`, `29102026`, ISO); a partial draft with explicit separators is kept as typed instead of being redistributed.
- `inputmode="numeric"` is added for numeric date formats unless the author already set one.
- The visible field is bounded by `maxlength` to one complete locale value (an authored `maxlength` wins), so an unparsable draft can never grow without limit.
- `format-on-type` / `formatOnType` disable the automatic separators; parsing, validation and the ISO value are unaffected.
- `aria-invalid` on the visible field once a commit fails, cleared when the draft parses again or a value is applied programmatically.
- `messages.outOfRangeDate` separates a date outside `min`/`max` from one disabled by `dateState`, `isDateDisabled` or the source. All shipped locales carry the new message.

### Changed

- Focus on a consumer-supplied field is application-owned: `<date-picker>` no longer draws an inner outline on its `<input>`. A design-system field keeps its own ring, its invalid color and its focus width in both the plain and the `@layer`-wrapped import of a host stylesheet, instead of being forced to the accent ring; a bare field keeps the browser's native indicator. `--dp-focus` and `--dp-focus-width` now scope to component-owned controls (header controls with the default `.dp-skin`, days, trigger). The one-rule recipe that gives a bare field the calendar ring is in [ACCESSIBILITY.md](docs/ACCESSIBILITY.md#visible-focus).
- Manual parsing is tolerant on separators and accepts the compact eight-digit form. A foreign component order (`10/29/2026` in `fr-BE`) and a two-digit year remain invalid.
- A partial draft with explicit separators (or a digit inserted inside a complete value) is kept exactly as typed and reported invalid at commit, instead of being redistributed by the entry formatter.
- Combining an external `data-mask` with `<date-picker>` is documented as unsupported: two writers on the same value have no defined caret behavior.

### Fixed

- Replacing a day inside a complete value no longer completes the first digit: with the day of `29/10/2026` selected, typing `15` commits `2026-10-15` instead of silently committing `2026-10-01`. The same rule covers the last group of a locale like `sv-SE`, where the caret is at the end of the text after the first digit.
- A paste is never read as a separator deletion: pasting `31022026` over a selected `31/02/2026` keeps all eight digits instead of dropping one, because only a `delete*` input erases the digit a removed separator separated.
- Whitespace in a typed draft is a separator like `/`, `-` and `.`, so `2 9 2026` reaches the parser instead of being redistributed into `29/20/26`.
- Submission safety covered by tests for the new entry path: an invalid draft never submits the previous ISO value, and native constraint validation blocks the form until the text is corrected.

### Known limitation

- Typing an ISO string character by character inside a masked field is reformatted as locale digits. Pasting the ISO string still works, and `format-on-type="false"` restores ISO-first typing.

## 0.6.0 — 2026-10-24

### Removed

- Endpoint dragging on `<date-picker range>`. The drag was a second interaction machine (pointer capture, travel threshold, trailing-click suppression, per-gesture endpoint identity) around rules the range machine already owns. The picker now moves a bound only through a calendar activation (`activateDate()` / `dateactivate`); an application that wants a pointer gesture writes the public API (`calendar.activateDate()` for availability plus the cancelable veto, then `picker.range`, then native `input`/`change` on the bound it moved). See [DECISIONS D9](docs/DECISIONS.md). A tested starting point ships in [CALENDAR-INTEGRATION.md](docs/CALENDAR-INTEGRATION.md), with the 4px travel threshold, stale-gesture and lost-capture handling, and a concurrent-`rangechange` guard. Touch handling, a cursor affordance, the discard of a draft in the other bound and a mid-flight endpoint switch stay application-owned.
- `DateRangeController` is no longer presented as public API in `docs/API.md`. The class was never exported by the package, so this is a documentation correction, not an API removal. Its internal `projectEndpoint()`, `moveEndpoint()` and the `endpoint` argument of `previewRange()` are gone.

### Changed

- The range `dateactivate` path has one entry point: click and keyboard share the same activation machine. `PickIntent` no longer carries an endpoint.
- Attributes are prepared offline and normalized at connect: a detached element no longer reflects or rewrites `value`/`min`/`max`/`display`, while getters keep returning canonical values. Invalid constraints are dropped when the element connects.

### Fixed

- A source load aborted by a reconnect can no longer clear the tracking of a newer load for the same month. `ensureDate()` reuses the in-flight request instead of aborting it and starting another one, so an activation is not refused by a load the component itself cancelled.
- `validate()` stops as soon as the session it started in is dead and returns authored native validity. A stale range validation no longer writes order errors on the rebuilt instance, and a stale single-mode validation no longer rewrites time-order validity on the new companions.
- Disconnecting a calendar removes its `data-loading` marker.

## 0.5.3 — 2026-10-24

### Fixed

- Prevent stale validation and deferred interactions from overwriting newer state or surviving lifecycle changes.
- A field commit now belongs to the connection that started it. Disconnecting or moving the picker while a typed date is still being validated cancels that work: the reconnected instance rebuilds from the live DOM and ignores the old result instead of clearing a newer value, writing a false "unavailable" validity or a stale hidden ISO, or emitting a late `valuechange`/`rangechange` (single and range mode).
- Stabilize calendar announcements, range placeholders, and invalid date/month attribute handling.
- Keep internal implementation details out of published TypeScript declarations.

## 0.5.2 — 2026-10-23

### Fixed

- The standalone build forwards its classic script's CSP nonce to the injected stylesheet, allowing nonce-protected styles without `unsafe-inline`.
- Keep activation intent tracking internal instead of exporting its `WeakMap` through the public calendar module and declarations.
- A form reset after a runtime `locale` change no longer swaps day and month: a reset default generated by the picker is reformatted with the new locale (an author-provided or app-changed `defaultValue` is left untouched).
- `<date-picker>` validates its initial value on connection, so a value outside `min`/`max`, disabled by `isDateDisabled` or refused by the source is reported invalid without waiting for an explicit `validate()`.
- The calendar year input accepts 9999 (an unrenderable 9999-12 still clamps to 9999-11) and always carries `min`/`max` bounds (1–9999 by default).
- `source`, `dateState`, `renderDay` and `isDateDisabled` on `DatePickerElement`, and `getDateState()` on `DateCalendarElement`, are typed instead of `any`.
- `custom-elements.json` lists the connect-time `range` attribute of `<date-picker>`.
- Two grid picks of the same day while the source is loading no longer commit after the popup closed or a newer interaction superseded them: each activation now carries its own intent instead of sharing one keyed by date.
- A `<date-picker>` inside a disabled `<fieldset>` refuses `show()` and grid commits, like a disabled input (editability now reads `:disabled`, not the `disabled` property).
- `dist/date-picker.min.css` and the CSS embedded in the standalone bundle are minified without lowering modern selectors/logical properties (min CSS 17.3 kB → 8.3 kB, standalone 89.5 kB → 83.8 kB).

### Tooling

- `test:syntax` parses sources with Bun's transpiler instead of `node --check`, which `bun run` redirected to Bun and which then executed the browser modules.
- WebKit browser runs pass: Tab-order tests use Alt+Tab on WebKit, and Chromium-only forced-colors assertions are skipped elsewhere.

## 0.5.1 — 2026-10-18

### Added

- Both `DateCalendarElement` and `DatePickerElement` expose static `setDefaultControlClasses()`, `getDefaultControlClasses()`, `setDefaultMessages()` and `getDefaultMessages()` methods. Classic/CDN scripts can configure shared defaults through `customElements.get("date-picker")` or `customElements.get("date-calendar")`, using the same defaults as the named ESM exports within that build.

### Changed

- Global control-class defaults now refresh connected elements, including instances with partial overrides. Assigning `controlClasses` replaces the previous partial map: omitted roles follow current global defaults, an explicit empty string restores the library skin for that role, and `null` resumes following all defaults. Pickers preserve this inheritance when forwarding overrides to their calendar.
- Global message defaults now refresh connected elements without a messages override, including field validation, format hints, triggers and popup labels. An instance message assignment still merges with the current defaults and pins that setting; assigning `null` resumes following global defaults. Disconnected elements read current defaults when reconnected.

### Fixed

- Writable public properties assigned before custom-element definition are reapplied through their setters on connection instead of shadowing the accessors. Options are applied before controls are built; picker `value` and `range` wait until fields and controllers are initialized. Range mode still requires the `range` attribute.
- Add classic-build regression coverage for shared defaults, live updates, partial overrides, reconnection and properties assigned before definition; include the property-upgrade helper in syntax checks and verify the constructor methods in package checks.

## 0.5.0 — 2026-10-17

### Added

- `controlClasses` on calendars and pickers, plus `setDefaultControlClasses()` / `getDefaultControlClasses()`, let host design systems own header control styling while preserving calendar layout and accessibility.

### Changed

- Update `@lekoala/floating` to `^0.3.1` without changing the picker integration API.
- Reuse bounded caches of Intl date formatters and digit maps. Range previews reuse the rendered day states and update only changed band cells; moving a preview no longer rebuilds accessible labels or invokes application state callbacks. `renderDay` receives the same state used for its cell. Call `calendar.render()` when callback-owned data changes; activation still checks current state.
- Share popup outside-click, reset and Escape listeners between single and range pickers.

### Fixed

- Preserve arbitrary Tailwind/shadcn control classes while HTML-escaping them on rendering; equivalent class assignments no longer rebuild the calendar. Remove redundant normalization and CSS layout declarations, and cover the control-class API in consumer type checks.

- `fixed-weeks` no longer throws at December 9999 with Saturday-first weeks: padding stops at the canonical boundary and retains five full rows. Civil padding now lives in `getMonthWeeks()` through its optional `fixedWeeks` option.
- Fetch source URLs are validated at adapter creation, resolving against the document or worker location. Without either base, relative URLs produce an explicit error instead of silently using localhost.
- Remove an unreachable validity branch in editable field input handling; document the snapshot semantics of global message defaults.

## 0.4.0 — 2026-10-12

### Added

- `datefocus` on `<date-calendar>`: a public seam for the date cell that actually took focus (`{ date, state }`, bubbling, not cancelable), so an application can follow keyboard navigation without reading internal `.dp-*` classes. It observes only: hover never emits it, a disabled day still does (grid navigation stays discoverable), and assigning `focusedDate` without moving DOM focus stays silent.
- `calendar.activateDate(date)`: the availability check plus the cancelable `dateactivate` seam plus selection, as one public path. Click, keyboard and the new endpoint drag all run through it, so a cancelled activation cannot be bypassed by choosing another input device.
- Range preview. While a range is being created, hovering a day or moving the keyboard focus projects the range the next pick would commit onto the band, and the pick commits exactly what was projected. The projection is visual only — no `rangechange`, no field write, no validation, no source request — it reads the month already loaded, and a day known to be unavailable promises nothing. Pointer hover never moves `focusedDate`.
- Endpoint drag on `<date-picker range>`. On a complete range whose ends sit on different days, each endpoint can be dragged with a mouse or pen (pointer events plus capture, armed only once the pointer travels). A handle never crosses the other one, an unavailable cell is not a drop target, `pointercancel` restores the committed band, and the drop runs the same projection and the same `ensureDate` + `dateactivate` path as a click. The popup stays open: a drag adjusts a range, it does not validate it. Touch keeps native scrolling and stays a plain tap.
- `DateRangeController` gains `project()`, `projectEndpoint()`, `previewRange()` and `moveEndpoint()`. Each interaction rule now exists once as a projection; the previews read the same projections the commit applies.

### Changed

- Month navigation uses vertical chevrons: up for the previous month, down for the next, matching PageUp/PageDown. Their orientation stays the same in RTL; accessible labels and navigation behavior are unchanged.
- **Calendar interaction never produces an inverted range** (see DECISIONS D6). While a range is being created, a second pick before the anchor is sorted instead of refused: `10` then `5` now commits `5 -> 10` rather than firing `dateinvalid`; `10` then `10` is a one-day range. A pick that completes a range from the other side is sorted the same way. Text entry keeps the opposite contract and may stay temporarily inverted with an order error.
- A range transition now describes the whole resulting pair (`{ status, endpoint, changedEndpoints, range, activeEndpoint, close? }`) and is applied in a single write, because a sorted second pick moves both bounds at once: one `rangechange`, with synthetic `input`/`change` only on the bounds that moved, and no intermediate inverted pair observable.
- `highlightedRange` now repaints the band in place instead of rebuilding the grid. A live preview no longer drops `renderDay()` nodes or fights the roving focus on every hover.
- A range preview never contributes a range start/end to a day's accessible name, so a proposal is not announced as a committed selection.

### Fixed

- The editable field now accepts the exact text it formats for locales whose `Intl` pattern embeds literal spaces or a suffix (`ko`, `hu-HU`, `bg-BG`, …). Literal segments keep their whitespace and each blank run matches as `\s*`, so `parse(format(d)) === d`; previously retyping `2026. 09. 06.` was rejected and a source load could clear the canonical value (`H1`).
- A `source` reload no longer re-homes the visible month. Re-validations triggered by `dateloadend` (or an observed attribute or `messages` change) commit with `moveDisplay: false`, so navigating the popup keeps the month the user chose instead of snapping `display` back to the selected value's month (`H2`).
- Rendering no longer throws at the calendar bounds. `getMonthWeeks()` stops from the last built week instead of advancing its cursor past the canonical window, the year editor is limited to `1..9998`, and `display` is clamped to the last renderable month, so December 9999 (and January 0001 with a Sunday first day) build a grid instead of raising (`B1`).
- `range.spec.js` freezes the clock in `beforeEach`, so the demo range fixtures stay September-based and the browser suite no longer fails on the current month (`M1`).
- A live range preview now repaints day labels when it is entered or left even if the band bounds are unchanged, so the "a proposal is not a committed selection" accessible-name contract also holds when hovering the anchor that already carries the band.
- Focusing a date whose month is outside the renderable window (e.g. `focusedDate = "0001-01-01"` with Sunday as first day) keeps the focused cell inside the rendered grid, so the roving `tabindex="0"` is never lost, and `previousMonth()`/`nextMonth()` no longer throw at the canonical `0001`/`9999` bounds.


## 0.3.0 — 2026-09-15

### Changed

- Visual rhythm pass (CSS only, no JS/API/DOM change): `--dp-gap` is now `0.375rem`, `--dp-header-block-gap` is `0.75rem`, and week rows use the new `--dp-row-gap` token (`0.375rem`), so the header, weekdays and days read as three separated tiers; the picker panel padding is `0.875rem 1rem`. The header keeps a single uniform horizontal gap: the extra `--dp-nav-gap` between year and prev/next is gone (see Removed).
- Deterministic default palette: neutral chrome (`--dp-bg` `#ffffff`, `--dp-fg` `#1f2328`, `color-mix`-derived muted/border/hover) with one functional accent (`--dp-accent` `#2563eb`, `--dp-accent-fg` `#fff`); hover stays neutral, the range band is accent at 18%, and selected/endpoints/today/focus carry the full accent.
- `today` no longer competes with stronger states: the base rule excludes `selected`/`range-start`/`range-end`, so an endpoint falling on today keeps its own treatment in normal rendering and in forced colors (no HC-specific override).
- Forced-colors block reduced to observed-loss fixes (2px `Highlight` border on selected/endpoints, in-range underline, pinned today marker); the inner ring, bold weight and `GrayText` reconstruction are dropped after capture review. The month select also hands its caret back to the browser there.
- Picker panel shadow is `rgb(15 23 42 / 0.12)`.
- The month select draws its own caret (`appearance: none` + `currentColor` gradient, mirrored under RTL) instead of the UA menulist arrow.
- Default visible-focus language for the direct inputs: the date field and the native time companions get an accent border plus a light halo with `outline: none`, while normal input appearance stays consumer-owned.
- Day cells focus with an inner ring (`outline`, `outline-offset: -2px`) instead of an outer outline: focus stays inside the cell, no longer reads as a second selected state, and never bleeds onto a neighbouring range band. The ring inverts to `--dp-accent-fg` on accent-filled cells. An `outline` (not an inset `box-shadow`) is used because forced colors computes `box-shadow` to `none`, which would erase the keyboard indicator.
- The calendar trigger is now a real button overlaid inside the date field's own box (like the native `input[type=time]` indicator) instead of a separate box joined to the field. The field reserves its place, keeps its border/background, and its own focus ring wraps the trigger; the trigger draws no chrome and shows a small inner ring when focused. Focus is only ever drawn on a real box — no host-level ring, no pseudo-element.
- `<date-picker range>` has one trigger per bound (`start`, `end`), each inserted right after its own field in DOM/tab order, sharing a single popup, calendar, source and state. Activating the other bound's trigger while open switches the active bound and keeps the popup open instead of toggling it shut; each trigger follows its own bound's `disabled`/`readonly` and gets a bound-specific accessible name.
- Closing the single picker returns focus to the control that opened it (field or trigger) instead of always the field. Range keeps restoring the active bound, since a first pick moves the workflow to the other bound.
- All date/time boxes are independently rounded: the from/to time companions are no longer square-cornered against each other, and each keeps its own gap.
- The date field now owns its whole box and its authored radius (the demo drops the old half-radius), which is a **visual contract change** for consumers who styled the field as the left half of a joined pair.

### Added

- `--dp-picker-button-size` (`2.5rem`): the calendar trigger width, also used to reserve `padding-inline-end` on the date field it is painted into.

### Fixed

- `ArrowDown` on the trigger opens the popup and enters the grid, so keyboard users keep a working path after focus returns there.

### Removed

- `--dp-nav-gap`. It only existed to space the prev/next group from month/year, and that irregularity read as an arbitrary hole in a four-control header. The header now uses `--dp-gap` everywhere; consumers who set the token can drop it.

## 0.2.0 — 2026-09-09

### Added

- Native time companions: one or two `input[type=time]` marked `[data-time-start]` / `[data-time-end]` beside the date. They stay fully native (own `name`/`value`/submission, no hidden input, no `picker.time` property); `value` stays a `YYYY-MM-DD` date, the picker only enforces from/to order and aggregates validity in `validate()`. Range mode leaves marked times native with a console warning. Datetime composition + timezone stay application/server-owned (D5).
- `<date-calendar>` month/year controls follow the `Intl` locale order (new `monthYearOrder()` helper; year-first for e.g. `ja` / `zh-CN`). The order is direction-independent: locale decides the linguistic order, `dir` only mirrors the layout.
- RTL through the inherited `dir` (no `isRTL` option): the header grid mirrors, the prev/next glyphs mirror via CSS, and actions plus ArrowLeft/ArrowRight stay chronological. Includes an Arabic-locale smoke test.
- Documented date + native time companions submit contract (`appointment[date]` / `appointment[time]`, from/to, future range projection); the core never builds a combined datetime.
- Five semantic CSS tokens so compact consumers (e.g. a mini-month sidebar) stay on the public surface: `--dp-header-control-size`, `--dp-header-block-gap`, `--dp-nav-gap`, `--dp-year-inline-size`, `--dp-day-radius`. Default rendering is unchanged.
- `month-format="short"` for compact headers: the month select shows abbreviated month names (anything else falls back to `long`); the accessible grid heading always keeps the long form. Forwarded from `<date-picker>` to its popup calendar.

### Fixed

- Keyboard navigation across a month boundary no longer snaps focus back onto the old date when it reappears as outside-month padding (`fixed-weeks` / edge weeks).
- A focused disabled day restores full opacity (muted number kept), so the focus outline and the date stay readable instead of washed out.
- A selected day outside the displayed month keeps accent-contrast text on the accent fill (the outside-month tint no longer overrides selection text).
- Header controls (month select, year input, nav buttons) share explicit vertical metrics, so compact `--dp-header-control-size` values render at equal heights instead of exposing UA padding differences.
- Long month names in a narrow track truncate with an ellipsis instead of painting under the native select caret.

## 0.1.1 — 2026-09-07

### Fixed

- `first-day="7"` no longer falls back silently to Monday: `7` is now a pure Sunday alias of `0`, so passing `@lekoala/calendar`'s ISO 1..7 weekday to the grid keeps the columns aligned. `normalizeFirstDay()` backs `startOfWeek` / `endOfWeek` / `getMonthWeeks` / `weekdayNames` and `CalendarModel`; values `2..6` keep their meaning and other values still throw (helpers) or fall back to `1` (attribute).
- The grid `<h2>` heading is now visually hidden (`dp-visually-hidden`) instead of duplicating the month/year selects while still naming the grid via `aria-labelledby` and keeping its `aria-live="polite"` announcement channel.

### Docs

- `show-week-numbers` documents that the ISO week column renders only when `first-day === 1` (Monday-first); with Sunday-first (`0`/`7`) it is silently withheld.
- `docs/CALENDAR-INTEGRATION.md` no longer recommends `focusedDate` as the agenda anchor: `display` and `focusedDate` are coupled (the roving-tabbable cell must stay visible), so the anchor belongs in application state decorated through `dateState` / `renderDay`. The demo now renders a visible anchor marker.

## 0.1.0 — 2026-09-07

Initial public release. The interaction contract, event names, public styling tokens (`--dp-*`) and component API are frozen; internal DOM/class names remain `.dp-*` implementation details.

### Added

- **`<date-calendar>`** inline calendar primitive:
  - separate `display` (month), `focusedDate` (roving keyboard target) and `value` (selected date); activation exposed as `dateactivate`;
  - `selection="none"` for mini-calendar/navigation use that never touches `value`;
  - `highlightedRange` presentation-only range band (`data-range-start` / `data-in-range` / `data-range-end` + accessible labels, forced-colors aware);
  - month/year navigation, `fixed-weeks`, `show-week-numbers`, `min` / `max`, `isDateDisabled`, `dateState`, `renderDay`;
  - abortable async `source` contract with stale-response protection.
- **`<date-picker>`** editable localized field with hidden canonical `YYYY-MM-DD` submission, native Popover + `@lekoala/floating`, `open-on-focus`, form reset/defaultValue, dynamic `name`/`form`, `readonly` / `disabled`, typed validation against the same resolved date state as the grid.
- **`<date-picker range>`** — two editable fields sharing one calendar surface (`[data-range-start]` / `[data-range-end]`), atomic `range` API with a single `rangechange`, active-endpoint interaction, cross-bound order validation, and supersession of stale async responses.
- **`linkDateRange(start, end)`** — external relationship between two independent pickers.
- **`dates`** pure civil-date helpers without `Date`/timezone/Temporal types in the public API.
- 16 locale message dictionaries (`ar`, `de`, `en`, `es`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt-BR`, `pt-PT`, `ru`, `tr`, `zh-CN`); all locale-shape formatting comes from `Intl`.
- Custom-elements manifest (`custom-elements.json`), generated `dist/` bundles and TypeScript declarations.

### Known limits

- The popup is non-modal (`aria-modal` absent) by design.
- In-place single-calendar range *selection* interaction is deferred; ranges are chosen through `<date-picker range>` or two linked pickers.
- Human screen-reader matrix (NVDA/VoiceOver/TalkBack) is still to be recorded in `docs/AT-CHECKLIST.md`.
