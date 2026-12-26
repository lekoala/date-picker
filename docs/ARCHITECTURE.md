# Architecture

## Goal

The package should remain much smaller than a scheduling calendar while covering the cases where a normal date field stops being enough.

The key architectural rule is that **the calendar is the primitive and the picker is a composition**.

```text
civil date helpers
       ↓
CalendarModel
       ↓
<date-calendar> ── source / date state / day decoration
       ↓
<date-picker> ─── input / parse+format / Popover / floating
       ↓
linkDateRange() or application navigation
```

## 1. Civil dates are the canonical model

Public values are `YYYY-MM-DD` strings. Public months are `YYYY-MM` strings.

A selected date is not an instant. The core therefore does not expose a JavaScript `Date`, epoch milliseconds, UTC conversion, timezone or `Temporal` object as the canonical API.

`Date` is used internally only as a browser primitive for safe UTC calendar arithmetic and `Intl.DateTimeFormat` presentation.

This keeps form values predictable and avoids accidental midnight/timezone conversions.

## 2. Four distinct concepts

The component must never collapse these concepts:

```text
display   = month currently rendered
focus     = current keyboard target
activate  = date explicitly actioned by click / Enter / Space
value     = selected date
```

Examples:

- changing the month select changes `display`, not `value`;
- pressing ArrowRight changes `focus`, not `value`;
- pressing Enter emits `dateactivate`;
- in `selection="single"`, accepted activation also updates `value`;
- in `selection="none"`, activation is left entirely to the consumer.

This is what lets the same `<date-calendar>` power both a date picker and the mini-calendar beside `@lekoala/calendar`.

`highlightedRange` is a separate, strictly explanatory concept: it paints a band over rendered cells (`data-range-start` / `data-in-range` / `data-range-end`) without touching `display`, `focusedDate`, activation or `value`. The picker, an inline calendar or an app-owned controller can attach a range for display; the band is validated by `normalizeRange()` (ordered, never reordered) so the presentation never represents a range the model would contest. The business range (which may be temporarily inverted or in progress) stays in whichever controller owns it and is only forwarded to `highlightedRange` when it is displayable.

## 3. True month math vs presentation

`dates.getMonthWeeks()` returns the true civil weeks that cover a month: 4, 5 or 6 full rows.

It does not know whether the UI wants a stable height.

`<date-calendar fixed-weeks>` pads the rendered grid to six rows. That choice belongs to presentation, not date math.

This mirrors the existing `@lekoala/calendar` direction: surrounding UI can consume the same true month primitive and decide how to display it.

## 4. DOM ownership

`<date-calendar>` owns the grid structure, focus semantics and interactive cells. A consumer cannot replace the day `td`.

Two extension seams are intentionally narrow:

### `dateState(date, sourceState)`

Returns state/metadata for one day. The core reads only generic fields such as:

- `disabled`;
- `description`.

Everything else remains application metadata.

### `renderDay(date, state)`

Returns a `Node`, `DocumentFragment`, string or nothing. The result is appended inside a component-owned, non-interactive, `aria-hidden` container. That container name is an implementation detail: consumers style the nodes they return and keep their own class names.

Accessible meaning belongs in `state.description`, not in purely visual dots/badges.

This prevents rich decorations from breaking grid semantics or keyboard behavior.

## 5. Constraints have one resolution path

`calendar.getDateState(date)` composes:

1. remote/source state;
2. `dateState()` application state;
3. `min` / `max`;
4. `isDateDisabled()`.

`enabled: true` is the explicit exception seam: when the resolved state carries
`enabled === true`, it lifts `isDateDisabled()` only. It never bypasses
`min`/`max` or the resolved `state.disabled` (source state merged with
`dateState()` output, so `dateState()` can already replace a source `disabled`).

Both click activation and typed picker validation use this resolved state.

There should not be one "disabled" implementation for the grid and another for manual text input.

## 6. Async source contract

A source is either a function or an object with `load()`:

```js
load({ start, end }, { signal })
```

The range is inclusive and covers the cells actually rendered for that month. With `fixed-weeks`, this can extend beyond the month itself.

Navigation cancels superseded loads using `AbortController`. Results are normalized to a map keyed by date.

A load reports three outcomes: `loaded`, `cancelled` and `failed`. A cancelled or failed load confirms nothing: the dates it covers stay **unknown**, `ensureDate()` returns `false`, cell activation ignores them, and a pending typed draft turns invalid until a later commit requests the load again (§11.1). `dateloaderror` keeps observing the failure; the loader error is never swallowed silently on the validation path.

Supported response shapes:

```js
{ dates: { "2026-09-10": {...} } }
{ "2026-09-10": {...} }
[{ date: "2026-09-10", ...state }]
```

No server URL, query parameter names or backend schema are hard-coded into the core. `createFetchSource()` is only a convenience adapter.

A load writes availability data and nothing else: it never carries a date to select. Commits are synchronous and read that data as it is when they run (§11.1).

## 7. Picker composition

`<date-picker>` enhances a direct child text input.

The visible input owns:

- label association;
- focus;
- typing, including the locale entry mask (`date-mask.js`);
- required state;
- validation UI;
- the localized display string.

A hidden input receives the original `name` and owns canonical form submission. This avoids Flatpickr's "pretty format means no editable input" tradeoff while preserving ordinary form submission.

The picker creates a `<date-calendar selection="none">` in a native manual popover. Once a `dateactivate` has been dispatched and not cancelled, it commits the canonical value, formats the visible input, closes the popup, then notifies (§11.2).

## 8. Popup responsibilities

Native Popover owns the top layer. `@lekoala/floating` owns coordinates and geometry updates.

If the Popover methods are unavailable at connect time, the picker starts no enhanced session. The authored fields own their text and native form state in this mode.

`placement` (attribute/property, `"bottom-end"` by default) chooses the preferred side and alignment relative to the date field (including its overlaid trigger) in single mode, or the picker host in range mode. Time companions do not extend the single-mode anchor. `"bottom-end"` supports a trigger at the end of the field (U1). The request is captured once per opening; changes while open apply on the next opening without invalidating pending work. Flip/shift remain owned by `@lekoala/floating`.

### Coordinate space

`picker.coordinateSpace` (`"viewport"` default, `"document"` explicit opt-in, JS-only, no attribute) is frozen once per opening in `show()`; `panel.style.position` is coupled:

```text
viewport (default) → fixed
document           → absolute
```

No layout inference is performed. Coordinate-space choice is consumer policy; `@lekoala/floating` owns only coordinate math and update tracking.

The picker does not implement:

- custom portals;
- dropdown parent options;
- manual clipping calculations;
- z-index escalation APIs.

The popup remains in authored DOM, preserving inherited locale/theme/density context.

## 9. Range relationships

Two product shapes cover the range cases, and both keep range rules outside the classes:

`<date-picker range>` shares **one** calendar surface between two editable fields. Each input is owned by a `DateFieldController`, in single and range mode alike: parsing, hidden ISO, commit, its own calendar trigger (inserted right after it), the combobox ARIA and the attributes the enhancement generated, and the teardown back to a native field. The fields are the only authority for the pair; the picker keeps only the active endpoint, and the pure machine in `date-range.js` (`projectRange()`, shared by activation and preview) decides each transition from that state. The active endpoint is also the bound a reopening without an explicit endpoint resumes on. The shell switches the active endpoint without closing the shared popup. `DatePickerElement` remains a shell: it coordinates DOM/popup/focus only. `value` is unavailable in range mode and `range` is the atomic pair API; only a displayable range reaches `highlightedRange`, which stays presentation-only: an ordered pair, or the start alone while the range is in progress or inverted (`displayableRange()`).

`linkDateRange(start, end)` keeps the external relationship for two visually separate pickers:

```text
end.min = max(authorMin, start.value)
start.max = min(authorMax, end.value)
```

It does not auto-correct values. If a new start date makes the current end invalid, the end input becomes invalid and the user decides what value replaces it.

## 10. Keep the class small

If `DateCalendarElement` or `DatePickerElement` starts absorbing pure rules, move them out.

Expected homes:

- date arithmetic → `date.js`;
- locale parsing/formatting → `intl.js`;
- locale entry mask (pure digit/caret projection) → `date-mask.js`;
- state transitions → `calendar-model.js`;
- what a day cell shows (attributes, accessible name) → `day-view.js`;
- payload normalization/fetch adapter → `source.js`;
- start/end relationship → `date-range.js`.

Rendering has one projection path. The calendar builds its skeleton once (live heading, header controls, table) and owns it for its whole life (§11.3): it is never checked or repaired. `render()` resolves every visible day's state, calls `renderDay`, then paints; a value, focus, band or preview change only paints, reusing those states. Painting applies the pure `dayView(date, state, context)` to every cell and writes only the attributes that changed, so a repeated preview writes nothing. Day cells are rebuilt only when the grid's rows change (another month, week count or week-number column): a cell keeps its date for life, so a keyboard move to another month focuses a new cell and is announced, while header controls keep their focus across every render.

Do not add a plugin system to solve a one-off rendering need.

## 11. Contract: commits, events, supported usage

This section is the contract audits are judged against. It applies the component principles listed in `AGENTS.md` (closed contract, synchronous mutations, pure projections, stable DOM, final notifications). It is deliberately small. Anything not listed as supported carries no guarantee: a defect that needs it is answered by "do not do that" or "disconnect and reconnect", not by a new guard.

### 11.1 Commits are synchronous

Deciding a value and applying it never straddle an `await`. Once it starts, every commit — typed (`blur`/`change`), calendar activation, `validate()`, form reset, programmatic `value`/`range` — reads the current state, decides and applies in one synchronous step. A form reset is browser-timed rather than application-timed: the component restore starts only once cancellation and native default restoration are complete (§11.3), then applies synchronously.

Loading source data is the only asynchronous state input. A load writes availability into the calendar's cache and nothing else (§6). The availability of a date is therefore a synchronous answer:

| Availability | Meaning | Calendar activation | Typed commit |
|---|---|---|---|
| enabled | no source, or its month is loaded, and the resolved state (§5) is enabled | proceeds | commits |
| disabled | the resolved state is disabled (`min`/`max`, `dateState`, `isDateDisabled`, source) | `dateinvalid` | invalid (`outOfRangeDate` / `unavailableDate`) |
| unknown | a source is set, no known constraint refuses the date, and its month is not loaded (loading, failed or cancelled) | ignored, nothing is emitted; a user pick requests the month's load | **pending** |

Known constraints decide first: a date outside `min`/`max`, or refused by `dateState`/`isDateDisabled`, is disabled at once, without waiting for a load (moving the display to its month still loads that month for display). Unknown is a property of a date, not of the component: while one month loads, the dates of months already loaded stay selectable.

Who provided a value decides what an unknown date means:

| Origin | Date unknown |
|---|---|
| initial HTML, `defaultValue` restored by reset, programmatic `value`/`range` | trusted: value and hidden ISO are kept |
| typed commit | pending: nothing is committed |
| calendar activation | refused: nothing is committed, no event |

The application may provide a canonical value without waiting for remote availability; user interaction is held to the component's constraints. The component assumes the happy path: an application value is correct, and nothing but the user or the application changes what it submits.

The typed draft has one status, `clean | editing | pending | invalid`:

- `clean`: the text shows the canonical value;
- `editing`: the user changed the text since the last commit;
- `pending`: a commit parsed a date whose availability is unknown. The text is kept, no ISO is submitted and the field reports `messages.checkingDate`. The commit requests a load for that month;
- `invalid`: a commit failed. The text is kept, no ISO is submitted, the field reports the failure and `aria-invalid`.

When a load ends (`dateloadend` or `dateloaderror`), the picker revalidates the **current** state:

- a `pending` field re-commits its *current* text through the ordinary commit. If the date is still unknown because the load failed, the field turns `invalid` with `unavailableDate`. A disabled field is barred from validation and skipped; re-enabling it re-reads the current state;
- an `invalid` field is left alone: a failed commit is terminal until the next explicit commit or `validate()`, so a load or configuration change never promotes a rejected draft into a value;
- an `editing` field is left alone: a load never commits a draft the user has not committed;
- a committed value is rechecked against the new availability. A value the source now refuses keeps its text and hidden ISO, since a load never changes a value, but it reports `unavailableDate` and `aria-invalid`, so native validation blocks the submission until the value changes.

Revalidation reads availability; it never requests a load. Only a user action (a typed commit, a pick on an unknown day), `validate()` or a new picker `source` requests one, so a failing source cannot cause a retry loop, and a click after a failed load is how the user retries. A pick that requested a load is never replayed when the load ends.

A draft stops being pending as soon as it is edited, replaced by a programmatic `value`/`range`, restored by a form reset, or torn down. Nothing remembers it: the load that ends later only finds the current state.

Known limitation: a pending draft whose load no longer runs stays pending, because revalidation never requests a load. This happens when the load is cancelled by navigating to another month, when it fails or ends while the field is disabled (re-enabling a `<fieldset>` is not observed), or for a date the calendar cannot display (`9999-12-31` in a Monday-first grid). The field keeps reporting `checkingDate` until its next commit (blur, `change`) or `validate()`, which requests the month again.

`validate()` is the one public operation that waits, and it waits without deciding. It commits every field the user edited synchronously (an untouched application value is not re-committed, so it keeps its hidden ISO), requests the loads of every date still unknown one month at a time (the calendar runs one load at a time; a range may need two), awaits them, then re-runs the same synchronous revalidation as a load end and resolves with native validity. Nothing decided before the wait is applied after it; if the picker was disconnected meanwhile, it only reads native validity.

Configuration changes are narrower operations. Changing `min`/`max`, `dateState` or `isDateDisabled` propagates that rule and revalidates the current state synchronously; it never commits an `editing` draft and never waits for a load. Replacing `source` invalidates the source cache and reloads the displayed month; on a picker, it also requests the months of committed or pending dates still unknown, one at a time, so a refused value blocks submission wherever the calendar is, then the displayed month again if those loads cancelled it; assigning the same source identity is a no-op, with `refreshSource()` as the explicit invalidation path.

`activateDate()` is synchronous; its boolean result may still be awaited. `ensureDate()` stays the public way to load a month before activating one of its dates.

What this rule removes, on purpose: commit generations, activation intents, and session checks after an `await` on the commit path. A late load can make the current state more accurate; it cannot resurrect an older intention.

Three asynchronous mechanisms remain, each narrow:

- source loads take an `AbortSignal`; a superseded load writes nothing and repaints nothing;
- deferred focus moves (`setTimeout`/`queueMicrotask`, required by Chromium focus behavior) are guarded by the connection's signal (`guard()` in `session.js`). Scheduling stays at the call site;
- the form-reset restore waits one task for the browser's cancellation decision and native default restoration (§11.3); it decides nothing before that point and never resurrects a pending operation.

### 11.2 Events: requests and notifications

| Kind | Events | A listener may |
|---|---|---|
| request — cancelable, before the commit | `dateactivate` | read the detail and call `preventDefault()` |
| notification — no built-in selection or navigation | `weekactivate` | navigate or highlight a week |
| notification — after the commit | `datechange`, `valuechange`, `rangechange`, synthetic `input`/`change`, `open`, `close` | read state and write new state |

The host learns about an accepted activation after `dateactivate` has finished dispatching, so a `preventDefault()` from any listener, including one on an ancestor, is respected without deferring the commit.

Writing `value`/`range` from a request listener is unsupported, and the component does not try to detect it: refuse a date with `preventDefault()`, or assign the value you want from a notification. One check remains after the dispatch, because it is cheap and a listener may legitimately close a dialog: if the calendar was disconnected, the activation stops there.

A notification is dispatched once the state, the DOM, the hidden fields, the validity and the popup are final for that operation. The operation ends there: nothing from it is painted or applied afterwards, so a write made by a notification listener is the last word. In the picker, an operation that spans several steps (a grid pick that sets the value, closes the popup and returns focus) queues its notifications and dispatches them in order at the end (`#operate()`): a `valuechange` listener already sees the popup closed, and may reopen it. The popup's change is queued first (`close` before `valuechange`/`rangechange`), so a listener that reopens it is never followed by a stale `close`. A queued `valuechange`/`rangechange` whose value is no longer current (a `close` listener assigned another one, which was notified at once) is dropped, so the last value event always matches the state; `input`/`change` carry no value and are still dispatched.

Focus is the one projection that cannot be final synchronously: it is moved in a timer, because Chromium drops a `focus()` made from a `keydown` handler. That deferred move yields to the notifications that ran before it: an opening cancels it, and a focus the application moved outside the popup (a listener advancing to the next field or a time companion) is kept. It only restores a focus still inside the closed popup or lost to `<body>`.

The browser's own events from typing (`input`, `change`, `blur`) are not component events: the component reacts to them and does not order them.

### 11.3 Supported usage

Light DOM is a styling and interoperability choice, not a public mutation API. The DOM inside a picker falls into three categories:

| Category | What | Contract |
|---|---|---|
| public API | documented properties, attributes, methods and events of `<date-picker>`/`<date-calendar>` | read and written as documented, live |
| author DOM | the date and time inputs, their labels, the initial HTML configuration | read at connect; afterwards only the native mutations listed below |
| internal DOM | hidden fields, triggers, popup, format hint, calendar header and cells, generated attributes | styled through documented CSS hooks, never modified by the application |

The component exclusively owns its internal DOM and keeps references to it for the whole session: it does not observe, check, repair or reconcile it. A property assigned before the element is defined is public API too (`upgradeProperties()`); a write into a child element is not.

Author DOM, live:

| Element | Policy |
|---|---|
| `disabled` / `readonly` on a date input, disabled ancestor `<fieldset>` | followed; editability is read at each commit with `matches(":disabled")` |
| `required` and other native constraints | native |
| form reset, `defaultValue` | followed; a reset restores the whole picker (both bounds in range mode) |
| visible input text | the user's draft, read at the next commit |

The reset restore runs once the browser's cancellation decision and native default restoration are complete. The picker follows the reset in the root containing its form, including a shadow root. Reset attempts made before the same deferred finalization form one restoration period: only accepted attempts can restore, the newest accepted attempt is authoritative for the default, and a cancelled attempt neither replaces an earlier accepted reset nor discards a revalidation interrupted while the period was pending (including the range of a failed load). A public `value`/`range` write newer than the newest accepted reset — in a reset listener or after `form.reset()` — is reapplied once native restoration is complete. The write revision used for that comparison is not a commit generation: no value or decision is captured for replay, and the deferred step re-reads the current value.

Author DOM, read once at connect; changing it requires disconnecting and reconnecting:

- single/range mode, the identity of the date inputs and of the time companions;
- the date input's `name` and `form` attributes, copied to the hidden field;
- authored `aria-describedby`, `placeholder`, `inputmode` and `maxlength`.

Not supported — no guarantee, no guard:

- writing `input.value` on an enhanced date input: the text belongs to the user, a value is assigned through `value`/`range`;
- renaming the date input, clearing its name or changing its `form` while enhanced;
- range bounds that belong to two different forms (detected at connect: the picker warns and leaves the inputs native);
- writing `value`/`range` from a `dateactivate` listener;
- setting custom validity on an enhanced date input: the component owns it while enhanced;
- replacing, removing or reordering the child inputs;
- any write into the internal DOM;
- sequences that only exist through a disconnect in the middle of an operation: disconnect is teardown.

Inside supported usage, a wrong submitted value, a stale commit event, a broken native form behavior or an accessibility loss remains a defect.

### 11.4 Teardown and reconnect

Disconnect is teardown. It guarantees a working native field, not a restoration of the historical DOM:

- generated nodes are removed: triggers, popup, format hint, hidden field;
- listeners, observers, deferred focus and source loads are released;
- the date input gets back its connect-time `name`;
- what the component added at connect is removed (`role`, the `aria-*` it set, a generated `placeholder`, `inputmode` or `maxlength`), and the authored `aria-describedby` is restored;
- custom validity and `aria-invalid` are cleared, so a component error never blocks the native form.

While enhanced, the picker owns custom validity and `aria-invalid` on its date inputs: each commit and revalidation overwrites them. One projection per field writes them (`DateFieldController.project()`), from error codes rather than translated messages: the field's own error first (draft, pending, availability), then the range order error, which only a clean field shows and which is blamed on the bound modified last. A messages change re-projects the codes; it commits and revalidates nothing. Application rules about which dates are acceptable belong in `isDateDisabled`, `dateState` or the source, which report through `unavailableDate`. Ownership starts at connect: an `aria-invalid` present in the HTML is replaced by the picker's own state.

Changes made to those attributes while enhanced or detached are not tracked.

Reconnect builds a new session from the live DOM. Native values and public configuration survive; popup, focus, pending drafts and the active bound do not. No event is emitted.

### 11.5 State authorities

Name the authority before touching sync code; everything else is a projection recomputed from it.

| State | Authority | Projections |
|---|---|---|
| single value | the field's canonical value (`DateFieldController.canonical`); the reflected `value` attribute before connection and while detached | hidden ISO, formatted text, `calendar.value`, `value` attribute, `valuechange` |
| range value | each bound field's canonical value | hidden ISOs, texts, `range`, `rangechange`, `calendar.highlightedRange` (only when displayable) |
| range workflow | the picker's active endpoint | transitions and previews, both read through `projectRange()` |
| calendar view | `CalendarModel` | DOM |
| availability | the calendar's source cache, written only by loads | resolved date state, validity |
| draft | input text | re-read at commit; one status `clean \| editing \| pending \| invalid` (§11.1) |
| native default | `input.defaultValue` | restored by reset; `#generatedDefault` separates a generated default from an application one |

Priority rules:

- every commit reads the current state and applies synchronously: there is no older commit left to supersede;
- assigning `value`/`range` replaces the draft: status `clean`;
- a form reset restores from `defaultValue`: status `clean`;
- a load updates availability, then the current state is revalidated; a load never selects.
