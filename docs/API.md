# API

The public surface — flat event names, `selection` values, `--dp-*` styling tokens and the `dateactivate`/`renderDay()` seams — is frozen in [DECISIONS.md](DECISIONS.md). Everything else stays internal and is free to change within the same major version.

## Browser compatibility

| Feature requirement | Chrome / Edge | Firefox | Safari (macOS and iOS) |
|---------------------|---------------|---------|------------------------|
| Native Popover API for the `<date-picker>` popup | 114+ | 125+ | 17+ |

These are the versions that introduced the popup prerequisite. Automated tests run on the Chromium, Firefox and WebKit versions bundled with Playwright. See the [Popover browser support table](https://developer.chrome.com/blog/introducing-popover-api#the_popover_attribute).

Without Popover, `<date-picker>` leaves its single or range inputs in charge of their own values and validity. The browser submits their current text under their authored names. Put fallback defaults and native constraints directly on the inputs, and use the input and form APIs for fallback interactions. Localized formatting, canonical hidden inputs and picker-specific validation require enhancement.

The inline `<date-calendar>` is independent of Popover. Its stylesheet uses modern features including `color-mix()`, `:has()` and `:focus-visible`. The same Playwright desktop engines cover its behavior.

## `<date-calendar>`

### Attributes / properties

- `controlClasses` — JS-only `{ month, year, nav }` partial class map; see header control styling below.

| Name                | Type             | Default            | Meaning                                      |
|---------------------|------------------|--------------------|----------------------------------------------|
| `value`             | `YYYY-MM-DD`     | `""`               | Selected date.                               |
| `display`           | `YYYY-MM`        | value/today month  | Month being rendered.                        |
| `min`               | `YYYY-MM-DD`     | `""`               | Earliest activatable date.                   |
| `max`               | `YYYY-MM-DD`     | `""`               | Latest activatable date.                     |
| `first-day`         | `0..6` (`7` alias) | `1`                | First weekday; Sunday=0, Monday=1. `7` is accepted as an ISO-style alias of Sunday (`@lekoala/calendar` uses 1..7) and never shifts the grid. Other values fall back to Monday. |
| `locale`            | BCP 47 string    | document/navigator | `Intl` locale.                               |
| `month-format`      | `long \| short`  | `long`             | Visible month-name style in the month select; anything else falls back to `long`. The accessible grid heading always keeps the long month/year form. |
| `selection`         | `single \| none` | `single`           | Whether accepted activation updates `value`. |
| `fixed-weeks`       | boolean          | false              | Request six full rows, limited by canonical date bounds. |
| `show-week-numbers` | boolean          | false              | Show ISO week numbers. The column renders only when `first-day === 1` (Monday-first): the ISO week and the displayed week only coincide then. With Sunday-first (`0`/`7`) the column is silently withheld. |
| `week-actions` | boolean | false | Turn visible ISO week numbers into buttons that emit [`weekactivate`](#weekactivate). Reflected by `weekActions`. |

`focusedDate` and `highlightedRange` are properties rather than reflected attributes.

### Weekend styling

Day cells and weekday headings expose `data-weekday` (Sunday = 0 through
Saturday = 6) and `data-weekend="true"` on Saturdays and Sundays, regardless
of column order. Use these hooks for custom styles or set the optional token
on a calendar or picker. The default colors stay unchanged. Outside-month,
disabled, selected and range dates keep their usual colors.

```css
date-calendar, date-picker {
  --dp-weekend-color: #08736b;
}
```

### `highlightedRange`

Presentation-only range band. It never changes `value`, `selection` or `focusedDate`. It accepts an ordered `{ start, end }` pair of `YYYY-MM-DD` values; `end` may be empty (range in progress), and a `start === end` range renders both endpoints with a dedicated label. `null` and `{ start: "", end: "" }` reset the band. Inverted ranges and `{ start: "", end: "…" }` throw a `TypeError` — the property never reorders or guesses. Styled spans render `data-range-start="true"`, `data-in-range="true"`, `data-range-end="true"` and extend each day's `aria-label` accordingly.

### Day cell data attributes

Day cells stay component-owned DOM (D3): `.dp-*` classes are not a styling API and the cell cannot be replaced. These read-only data attributes are stable hooks for application-owned interactions:

- `data-date="YYYY-MM-DD"` — canonical date of the cell;
- `data-range-start` / `data-in-range` / `data-range-end` — band position painted from `highlightedRange` (a one-day range carries both start and end);
- `data-range-preview` — on the calendar, not the cell: the band is a proposal, so cells stop contributing a range start/end to their accessible name while it is set.

Applications may read them (for example to hit-test a pointer gesture, see [CALENDAR-INTEGRATION](CALENDAR-INTEGRATION.md)); they must not write them.

### Callback properties

```js
calendar.isDateDisabled = (date) => boolean;
calendar.dateState = (date, sourceState) => ({
  disabled,
  enabled, // true = lifts isDateDisabled() only; never min/max or resolved disabled
  description,
  ...applicationMetadata
});
calendar.renderDay = (date, state) => Node | string | null;
```

`renderDay` decorates the day cell; it cannot replace the interactive cell. The returned node is placed inside a component-owned, non-interactive container that is `aria-hidden`. That container has no stable class name: style the nodes you return, not the component's internals (see [DECISIONS.md](DECISIONS.md#d3--css--dp--is-public--dp--is-not)).

### Source

```js
calendar.source = async ({ start, end }, { signal }) => payload;
```

or:

```js
calendar.source = {
  load({ start, end }, { signal }) { ... }
};
```

Assigning a different source invalidates the loaded ranges and reloads the displayed month. Assigning the same source identity is a no-op; call `await calendar.refreshSource()` for an explicit refresh.

### Methods

```js
calendar.previousMonth();
calendar.nextMonth();
calendar.focusDate("2026-09-10");
calendar.focusGrid();
calendar.getDateState("2026-09-10");
calendar.activateDate("2026-09-10"); // boolean, synchronous
await calendar.ensureDate("2026-09-10");
await calendar.refreshSource();
calendar.render();
```

### Events

#### `weekactivate`

Click a week number, or press F2 from any day in that row and then Enter or Space.
F2 or Escape returns to the focused day. The buttons add no Tab stops.

```html
<date-calendar id="weeks" selection="none" show-week-numbers week-actions></date-calendar>
```

```js
const weeks = document.getElementById("weeks");
weeks.addEventListener("weekactivate", ({ detail }) => {
  const { start, end } = detail;
  weeks.highlightedRange = { start, end };
});
```

This bubbling, non-cancelable notification carries the full Monday–Sunday
interval and ISO week year, for example
`{ start: "2025-12-29", end: "2026-01-04", week: 1, weekYear: 2026 }`.
The calendar leaves `value`, `highlightedRange`, `focusedDate` and `display`
unchanged and emits no day activation. A listener can navigate or highlight
the week immediately. Rows wholly outside `min`/`max` retain plain numbers.
Individual disabled or unloaded days do not block week navigation.

#### `dateactivate`

Cancelable. Fired for an allowed date after explicit click / Enter / Space.

```js
calendar.addEventListener("dateactivate", (event) => {
  console.log(event.detail.date, event.detail.state);
});
```

Cancel it to refuse the activation before selection:

```js
calendar.addEventListener("dateactivate", (event) => {
  if (applicationRule(event.detail.date)) event.preventDefault();
});
```

`activateDate(date)` runs that same path on demand, synchronously: availability
check against the data already loaded, then the cancelable event, then
selection. Click, keyboard and the range endpoint drag all go through it, so an
application that cancels `dateactivate` cannot be bypassed by a different input
device. With a `source`, a date whose month is not loaded yet is not activated
(`false`, no event); `await calendar.ensureDate(date)` first to load it. Dates
of months already loaded stay selectable while another month loads. A click or
Enter/Space on a day that is not loaded asks for its month again, which is how
a user retries after a failed load; the pick itself is never replayed.

A `dateactivate` listener may read the detail and cancel. Assigning `value`
from it is unsupported and not detected: cancel, or assign from a
notification. `datechange` and `change` are notifications, dispatched once the
selection is painted; their listeners may assign freely.

#### `datefocus`

Fired when a date cell actually receives focus, with `{ date, state }`. Arrow,
Home, End, PageUp and PageDown all emit one through the cell that took focus.

```js
calendar.addEventListener("datefocus", (event) => {
  console.log(event.detail.date);
});
```

It observes navigation and nothing else: a disabled day still reports it (grid
navigation stays discoverable), hover never does, and assigning `focusedDate`
without moving DOM focus stays silent. The three verbs are distinct —
`datefocus` observes, `dateactivate` requests an activation, `datechange`
observes a selection.

#### `datechange`

Fired when `selection="single"` changes `value`.

#### `dateinvalid`

Fired when the user tries to activate a disabled/out-of-range date.

#### `displaychange`

```js
{
  display: "2026-10",
  start: "2026-09-28",
  end: "2026-11-08"
}
```

The range reflects rendered cells (and therefore includes six-row padding when enabled).

#### Source lifecycle

- `dateloadstart`
- `dateloadend`
- `dateloaderror`

## `<date-picker>`

Markup:

```html
<label for="arrival">Arrival</label>
<date-picker value="2026-09-10" locale="en-GB">
  <input id="arrival" name="arrival" required>
</date-picker>
```

The direct child text input is required. On enhancement its `name` and `form` move to an internal hidden input that submits the canonical ISO value. They are read once at connect: renaming the input or changing its `form` while enhanced is unsupported (disconnect, change it, reconnect). `disabled` and `readonly` are followed live; a `disabled` change reaches the hidden input through a `MutationObserver`, so code that reads `FormData` in the same task as that change must wait for the next microtask. Teardown gives the input back its connect-time `name` (see [ARCHITECTURE §11](ARCHITECTURE.md#11-contract-commits-events-supported-usage)).

### Attributes / properties

- `controlClasses` — JS-only `{ month, year, nav }` partial class map; see header control styling below.

- `value` — canonical selected date;
- `locale`;
- `min`;
- `max`;
- `open-on-focus` — boolean (default `true`): open the popover when the input receives focus without moving focus; `open-on-focus="false"` keeps focus alone passive;
- `format-on-type` — boolean (default `true`): render typed digits with the locale separator (`29102026` → `29/10/2026`); `format-on-type="false"` keeps the draft exactly as typed. Parsing, validation, `min`/`max` and the ISO value are unaffected;
- `month-format` — `long | short` (default `long`): visible month-name style forwarded to the popup calendar;
- `open` — read-only: whether the popover is shown;
- `openOnFocus` / `formatOnType` — property forms of `open-on-focus` / `format-on-type`.
- `placement` — attribute and property, default `"bottom-end"`: `top`, `right`, `bottom` or `left`, optionally suffixed with `-start` or `-end`. Alignment is logical (respects RTL); the side is physical. Missing, empty or invalid values resolve to `"bottom-end"`. For a button at the end of the field, use `placement="bottom-end"`. In single mode, the reference is the date field including its overlaid trigger, excluding any time companions. In range mode, the reference remains the picker host for the shared popup. Floating positioning may flip or shift to fit the viewport. A change while open applies on the next opening and does not invalidate pending work.

### Manual entry

The visible field is the editing surface; the canonical value changes only when a commit runs (`blur`, `change`, `validate()`, or a programmatic assignment).

- **Format.** Group order, separator and placeholder come from `Intl` for the effective `locale`; there is no per-country table. A locale whose numeric pattern is not three groups split by one simple separator (for example `hu-HU` → `2026. 09. 06.`) keeps plain typing with no automatic separators, still bounded to the length of one formatted value.
- **Typing.** Digits are rendered into the locale pattern as they are typed: `2`, `29`, `29/1`, `29/10`, `29/10/2026`. The caret keeps its logical digit position, and deleting a separator removes the digit it separates instead of re-inserting it — only a real deletion does that, never a paste that happens to keep the same digits.
- **Only an append is completed.** An edit inside an existing value is kept as typed and normalized at commit: with the day of `29/10/2026` selected, typing `15` produces `15/10/2026` and commits `2026-10-15`. A caret at the end is not enough to call it an append, because replacing the last group ends there too (`29` → `1` in `2026-10-29`); the draft must extend the previous one. Reformatting mid-edit would add a leading zero, move the caret to the end and push the second digit outside the group being replaced.
- **Complete values use the existing parser.** A draft that parses is normalized to the locale format, whatever shape it was typed or pasted in: `2/9/2026`, `29-10-2026`, `29.10.2026`, `29 / 10 / 2026`, `29102026` or ISO. Typing or pasting into the field normalizes immediately; a paste that replaces an existing draft is normalized by the commit, so pasted text is never rewritten under a caret that did not move.
- **A partial draft with explicit separators is kept as typed.** `2/9/20` and `2 9 2026` are not redistributed by the mask; they are normalized when the parser can read the complete date, or reported invalid at commit. Whitespace is a separator like `/`, `-` and `.`, so a space inside a group is never dropped. Inserting a digit inside an already complete value is refused by the field bound; a longer draft can only come from a programmatic write and is kept as typed rather than silently truncated.
- **Tolerant, not guessing.** Separator variants and the eight-digit compact form are accepted, but the component order is never inferred: `10/29/2026` is invalid in `fr-BE`, and a two-digit year is refused.
- **Intermediate drafts are allowed.** No per-character rejection: `31/02/` and `2` are normal editing states. Only a complete, committed value is validated.
- **Invalid drafts are kept.** A committed draft that does not parse, exists outside `min`/`max`, or resolves to a disabled date keeps its text, reports native validity (`setCustomValidity`), sets `aria-invalid`, and never fills the hidden ISO field. The previous canonical value is not restored. Editing the draft again clears `aria-invalid` (not the native invalidity) until the next failed commit.
- **Pending availability.** With a `source`, a typed date that no known constraint refuses but whose month is not loaded yet is neither accepted nor refused: the draft is *pending*. It keeps its text, fills no ISO field and reports `messages.checkingDate`. The commit requests the load; when it ends, the field revalidates its *current* text if it is still pending. A failed load leaves the date unconfirmed: the draft turns invalid with `messages.unavailableDate`, and the next commit tries again. Editing the draft, assigning `value`/`range` or resetting the form ends the pending state, so a late load never commits an older draft. If its load is cancelled (for example by navigating to another month) or ends while the field is disabled, the draft stays pending until its next commit or `validate()`, which requests the month again ([ARCHITECTURE §11.1](ARCHITECTURE.md#11-contract-commits-events-supported-usage)).
- **Application values are trusted.** An initial value, a value restored by reset or a programmatic `value`/`range` keeps its hidden ISO while its month loads. If the source then refuses it, the value and ISO stay (a load never changes a value) but the field reports `messages.unavailableDate` and `aria-invalid`, which blocks native submission until the value changes.
- **Validity ownership.** While enhanced, the picker exclusively owns custom validity and `aria-invalid` on its date inputs; native constraints such as `required` remain supported. Do not call `setCustomValidity()` on an enhanced date input: express date rules through `isDateDisabled`, `dateState` or the source, and keep form-level and server errors on application-owned elements. This starts at connect: an `aria-invalid` present in the HTML is replaced by the picker's own state, so render a server error as a message linked through `aria-describedby`.
- **Submission.** While the visible draft differs from the canonical value, the hidden ISO field is empty, and native constraint validation blocks the submission. The distinction is reported through `messages.invalidDate` (unreadable or impossible date), `messages.outOfRangeDate` (`min`/`max`), `messages.unavailableDate` (disabled by `dateState`, `isDateDisabled` or the source) and `messages.checkingDate` (availability not loaded yet).
- **Keyboard.** `inputmode="numeric"` is added when the format has a mask; a `maxlength` matching one complete formatted value is added for every numeric date format, so an unparsable draft cannot grow without limit. Authored `inputmode`/`maxlength` values are never overridden; `autocomplete` and `pattern` stay the application's.
- **Programmatic changes.** Assigning `value`/`range` supersedes any draft, reformats the field and clears validity and `aria-invalid`. The visible text belongs to the user: writing `input.value` directly on an enhanced date input is unsupported. An unparsable authored `value` is kept at connect as a draft, read by the next commit or `validate()`.
- **Configuration changes.** Changing `min`/`max`, `dateState`, `isDateDisabled` or `source` revalidates the current state but never commits a draft still being edited. A committed draft that failed stays invalid until its next explicit commit or `validate()`; a pending draft is re-evaluated against the current rules and data. Assigning a new `source` also loads the months of committed and pending dates, even when the calendar displays another month. Commits remain `blur`, `change`, `validate()`, calendar activation, reset and programmatic assignment.
- **Do not add an external mask.** The picker owns the input's formatting; combining it with `data-mask` or another masking library means two writers on the same value with no defined caret behavior.
- **Known limitation.** Typing an ISO string character by character is read as locale digits (four digits fill a locale group). Paste the ISO string or use `format-on-type="false"` for ISO-first entry.

### Native form semantics

- `disabled` — non-editable, popup cannot open, field is not submitted.
- `readonly` — non-editable, value is still submitted, popup cannot open (the trigger is disabled).
- Clearing the editable input clears the canonical value; the component does not render its own clear button.
- `input.defaultValue` (or the input's `value` attribute) is the source of truth for the next `form.reset()`, which restores canonical + visible representations and revalidates. Reset is followed in the form's root, including a shadow root. A cancelled reset restores nothing, including when cancellation comes from a real reset-button activation. Resets made before the same deferred restoration form one period: only accepted resets restore, the newest accepted reset is authoritative, and failure information received for a pending draft is not lost. A value explicitly assigned after the newest accepted reset is reapplied.

### Forwarded callback properties

- `source`;
- `dateState`;
- `renderDay`;
- `isDateDisabled`;
- `messages`.

### Popup positioning

- `coordinateSpace` — JS-only, `"viewport"` by default.

```text
"viewport"
  panel uses position: fixed
  general/default integration

"document"
  panel uses position: absolute
  explicit optimization when the application knows the picker
  reference moves with root-page scrolling
```

`document` follows the `@lekoala/floating` consumer contract: the picker panel is a top-layer popover, so its absolute positioning resolves against the initial containing block; the application remains responsible for knowing that the `<date-picker>` reference itself moves with the root document. Changing `coordinateSpace` while open configures the next opening, never the current one. See the `@lekoala/floating` documentation for the coordinate-space doctrine.

### Read-only properties

```js
picker.input;
picker.calendar;
```

### Methods

```js
picker.show();
picker.hide();
await picker.validate();
```

`validate()` commits the text of every field the user edited synchronously, then requests and awaits, one month at a time, the loads of every date still unknown (a pending draft or a trusted value whose month is not loaded, possibly two months in range mode). An untouched application value is never re-committed: if the source refuses it, it reports `unavailableDate` but keeps its hidden ISO. It then revalidates the current state, as a load end does, and resolves with native validity; nothing decided before the wait is applied after it. It applies on a readonly field, never on a disabled one. When disconnected or running without Popover support, it returns the current native validity of the authored date/time inputs.

### Events

- `valuechange` — canonical value changed;
- `open`;
- `close`.

Calendar selection also dispatches normal bubbling `input` and `change` events on the visible input.

### Time companions

Date with one time:

```html
<date-picker>
  <input name="appointment[date]">
  <input type="time" data-time-start name="appointment[time]">
</date-picker>
```

```text
appointment[date] = 2026-09-10
appointment[time] = 09:30
```

Date with from/to times on the same day:

```html
<date-picker>
  <input name="appointment[date]">
  <input type="time" data-time-start name="appointment[from]">
  <input type="time" data-time-end name="appointment[to]">
</date-picker>
```

```text
appointment[date] = 2026-09-10
appointment[from] = 09:30
appointment[to] = 11:00
```

The submit contract is: `date-picker` owns the civil date selection, the time inputs own their civil time values, the authored HTML `name`s own the submitted structure, and the server/application owns datetime composition plus timezone. The picker never constructs a combined datetime, timestamp or timezone-bearing value.

Future range + time projection (not supported yet — range mode leaves marked times native with a console warning):

```text
period[start][date]
period[start][time]
period[end][date]
period[end][time]
```

Optional native time companions (one or both). They are direct children, fixed at connect time, and stay fully native: no hidden input, no `picker.time` property, no `timechange` event — their `input`/`change` events bubble like the date field's. `value` stays a `YYYY-MM-DD` date. The picker only enforces from/to order (`start <= end`, equality allowed, see [D5](DECISIONS.md)); a missing, empty or `disabled` time lifts the constraint, and `validate()` aggregates date validity, native time validity and that order. Range mode does not support time companions yet: marked times there are left native with a console warning.

## `<date-picker range>` — shared range surface

```html
<date-picker range>
  <input data-range-start name="arrival" aria-label="Arrival">
  <input data-range-end name="departure" aria-label="Departure">
</date-picker>
```

Two editable fields share one calendar popup. The mode is fixed at connect time (`range` attribute + both marked direct child inputs); switching single/range at runtime is not supported in V1.

Each field gets its own calendar trigger, inserted right after it (`start`, then its trigger, `end`, then its trigger), so DOM order matches visual/tab order. Both triggers point at the same popup; activating the other bound's trigger while it is open switches the active bound and keeps it open.

### Strict API

- `range` — atomic get/set of `{ start, end }` (canonical `YYYY-MM-DD`). The setter validates through `normalizeRange` (ISO-only, ordered; inverted throws) and applies both bounds, the visible fields and both hidden fields **before** one `rangechange` event — no intermediate new-start/old-end state is observable.
- `value` — `undefined` in range mode; assigning throws a `TypeError`.
- `input` — `undefined` in range mode; the authored inputs remain the consumer-facing fields.
- `startValue` / `endValue` — deferred; do not exist yet.

Each field keeps its own name, hidden ISO input and validation. There is no `rangeDrop`-style polymorphic pair.

### `rangechange`

```js
picker.addEventListener("rangechange", (event) => {
  console.log(event.detail); // { start, end } — may be incomplete or inverted
});
```

The business range may be temporarily incomplete or inverted; `calendar.highlightedRange` only ever receives a displayable (ordered) range.

### Interaction

- When an ordered range is complete, picking before its start updates only the start; picking after its end updates only the end, regardless of the opening field. The popup closes after this update. An uneditable target bound refuses the activation.
- Otherwise, opening through a field targets that bound (`activeEndpoint`). Picking from `start` commits it, moves the endpoint to `end` without closing, and a second pick commits and closes.
- **Calendar interaction never produces an inverted range.** While a range is being created, a second pick before the anchor is sorted rather than refused: `10` then `15` gives `10 -> 15`, `10` then `5` gives `5 -> 10`, and `10` then `10` a one-day range. That transition moves **both** bounds at once and is applied in a single write — one `rangechange`, with synthetic `input`/`change` on each bound that moved, and no intermediate inverted pair ever observable. Typed text keeps the opposite contract and may be temporarily inverted (see [DECISIONS D6](DECISIONS.md)).
- Changing one bound of an already complete pair keeps that bound's identity: moving `end` before `start` is refused (`dateinvalid`, nothing changes) instead of rewriting the other field. The same identity rule applies when typing left the pair inverted: a calendar pick that would keep the inversion is refused, while a pick consistent with the targeted bound repairs the order.
- **Preview.** While a range is being created, hovering a day or moving the keyboard focus projects the range the next pick would commit onto `calendar.highlightedRange`, and the pick commits exactly what was projected. The projection is visual only: no `rangechange`, no field write, no validation and no source request. It uses the same availability as the pick: a disabled day, or a day whose month is not loaded yet, promises nothing. Pointer hover never moves `focusedDate`, which stays the keyboard target. Leaving the grid, Escape and closing the popup restore the committed band.
- Adjusting an existing bound by pointer (dragging an endpoint) is application-owned: see [DECISIONS D9](DECISIONS.md) and the recipe in [CALENDAR-INTEGRATION.md](CALENDAR-INTEGRATION.md). The picker itself only moves a bound through a calendar activation (`activateDate()` / `dateactivate`).
- Each bound owns its trigger (`input[data-range-start]` then its trigger, `input[data-range-end]` then its trigger); the two triggers share **one** popup, calendar, source and state. Pressing the other bound's trigger while the popup is open switches the active bound and keeps it open instead of toggling it shut. A trigger never opens a `readonly`/`disabled` bound.
- Typing stays independent per field. Moving `start` past `end` keeps both values and flags the *modified* bound with `rangeOrderStart`; fixing either side revalidates both. Parse/source errors are never cleared by cross-bound revalidation.
- A pick is decided synchronously against the availability already loaded: a day whose month is still loading is not activated, and no pick is ever applied later.
- Both bounds must belong to the same form. A pair split across two forms is detected at connect: the picker warns and leaves both inputs native.

## `linkDateRange(start, end)`

```js
const cleanup = linkDateRange(startPicker, endPicker);
```

Keeps effective start/end bounds synchronized and revalidates both inputs. Returns a cleanup function: call it once to detach the relationship.

Constraint ownership: the `start.max` and `end.min` present at link time are the base bounds. While linked, the link owns those two properties. To change one of them, call the cleanup, change it and link again. Cleanup restores the base bounds.

## `normalizeRange` and `rangePosition`

```js
import { normalizeRange, rangePosition } from "@lekoala/date-picker";

normalizeRange({ start: "2026-09-10", end: "2026-09-15" }); // { start, end }
normalizeRange(null); // { start: "", end: "" }
rangePosition("2026-09-12", range); // "start" | "in" | "end" | "single" | ""
```

`normalizeRange` validates an ordered displayable range and never reorders: an inversion or an `end` without a `start` throws. `rangePosition` classifies one day within a displayable range (see [`highlightedRange`](#highlightedrange)).

## `createDateAdapter(locale)`

Locale-aware editable numeric adapter:

```js
const adapter = createDateAdapter("fr-BE");
adapter.placeholder;             // DD/MM/YYYY
adapter.format("2026-09-06");    // 06/09/2026
adapter.parse("06/09/2026");     // 2026-09-06
```

ISO input is accepted as a fallback even when the locale display is different.

## Locales

`setDefaultMessages(partial)` merges global defaults and refreshes connected elements without a messages override, including picker field validation, triggers and popup labels. `getDefaultMessages()` returns a copy. Assigning `element.messages` merges that assignment with the current global defaults, not with the previous assignment. Assigning `null` resumes following global defaults.

Control-message dictionaries ship per locale and can be attached through the `messages` property:

```js
import fr from "@lekoala/date-picker/locales/fr";
calendar.messages = fr;
```

Available tags: `ar`, `de`, `en`, `es`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt-BR`, `pt-PT`, `ru`, `tr`, `zh-CN`. `en` mirrors the built-in defaults.

Only the short control labels (choose/change date, month/year names, grid heading, validation messages, format hint, week heading) are locale data. Everything locale-shaped on screen — month/weekday names, the editable pattern and placeholder, parsing and digit normalization — comes from `Intl` via the `locale` attribute, so a dictionary is never required for a new language to display correctly.

## `dates`

Pure helpers are exported as a namespace:

```js
import { dates } from "@lekoala/date-picker";
```

Public helpers:

- `isLeapYear`
- `daysInMonth`
- `parseDate`
- `isDate`
- `monthKey`
- `toISODate`
- `compareDates`
- `addDays`
- `addMonths`
- `addYears`
- `shiftMonth`
- `startOfMonth`
- `endOfMonth`
- `dayOfWeek`
- `startOfWeek`
- `endOfWeek`
- `normalizeFirstDay`
- `getMonthWeeks`
- `clampDate`
- `todayISO`
- `isoWeekNumber`

`normalizeFirstDay(firstDay)` maps `7` to `0` (Sunday) and returns `0..6` unchanged; any other value throws a `RangeError`. It backs `startOfWeek`, `getMonthWeeks` and `weekdayNames`, so those accept `7` as the ISO-style Sunday alias `@lekoala/calendar` uses while `2..6` keep their current meaning.

## Header control styling

`setDefaultControlClasses(partial)` and `getDefaultControlClasses()` are named package exports, alongside `setDefaultMessages()` / `getDefaultMessages()`. Class defaults are resolved per role when used and refresh connected elements with inherited roles. The getter returns a copy.

The same four functions are available as static methods on both `DateCalendarElement` and `DatePickerElement`. For the classic build, call them through the registry after the script has loaded:

```js
const Picker = customElements.get("date-picker");
Picker.setDefaultControlClasses({ month: "select sm", year: "input sm", nav: "btn outline sm icon-only" });
Picker.setDefaultMessages({ chooseDate: "Choose a date" });
const classes = Picker.getDefaultControlClasses();
const messages = customElements.get("date-calendar").getDefaultMessages();
```

Both constructors delegate to the same defaults as the named ESM exports within that build. Class defaults update inherited roles on connected elements; explicitly assigned roles stay unchanged. Message defaults update elements without a messages override. All writable public properties assigned before definition are replayed through their setters on connection. Picker `value` and `range` are replayed after its fields and controllers are initialized; `range` still requires the `range` attribute. Read-only properties remain read-only.

Both elements expose `controlClasses`. Assignment stores only the normalized roles provided, replacing the previous partial map. Each omitted role follows its current global default when read or rendered, regardless of assignment order. An empty string explicitly restores the default skin for a role; `null` resumes following global defaults. The picker forwards only its own partial map to its shared calendar, including in range mode. There is no HTML attribute.

Each non-empty role uses only the author's skin (including caret, hover, disabled and focus). Grid layout, year track width and month truncation stay component-owned. Day cells and the picker trigger are excluded. Class lists are whitespace-normalized and deduplicated; tokens containing control characters or using the reserved `dp-*` namespace are ignored. Arbitrary utility classes such as `[&>svg]:size-4`, `data-[state=open]:bg-muted` and `aria-[disabled=true]:opacity-50` are preserved. Values are HTML-escaped on rendering, including quotes and HTML delimiters. Reassigning equivalent normalized classes leaves the rendered controls and grid intact.

## Render snapshots and range previews

A full `calendar.render()` resolves each visible day's state once through `dateState` and, unless explicitly enabled, `isDateDisabled`. The grid and `renderDay` use that same state snapshot. Range-band updates reuse it without calling these callbacks again. If a callback reads mutable application data, call `calendar.render()` after changing that data. Assigning callbacks, changing calendar options or completing a source load already rebuilds the snapshot. Activation still reads current state and checks source availability.

`fixed-weeks` requests six complete rows. At the end of the canonical date window, December 9999 with Saturday as the first weekday renders five rows rather than padding beyond `9999-12-31`. `dates.getMonthWeeks(value, { firstDay, fixedWeeks: true })` uses the same rule; its default remains unpadded.

`createFetchSource()` resolves and validates its URL when the adapter is created. Relative URLs use `document.baseURI` in a document or `globalThis.location.href` in a worker. Without either base, an absolute URL is required and a relative URL throws an explicit `TypeError` immediately. There is no implicit localhost base. Cancellation and optional timeouts belong to the caller's `AbortSignal`.
