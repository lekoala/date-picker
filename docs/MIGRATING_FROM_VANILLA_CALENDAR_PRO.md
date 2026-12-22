# Migrating from Vanilla Calendar Pro

This guide targets the Vanilla Calendar Pro 3.x flat-options API (checked against
the 3.4.3 source tree), `@lekoala/date-picker` 0.7.x and
`@lekoala/calendar` 0.6.x. Older Vanilla Calendar Pro releases use different
option shapes; consult their versioned documentation before applying the examples.

**Version note.** The ISO week actions and animated mini-calendar demo are
in [Unreleased](../CHANGELOG.md#unreleased). The 0.7.0 calendar
displays ISO week numbers as labels only.

**Choose the right component first.** This is not a drop-in replacement.
Vanilla Calendar Pro is primarily a date/time picker. The LeKoala packages
separate civil-date selection from event and resource scheduling.

| If your existing calendar is used for… | Use |
| --- | --- |
| Choosing one date inline | `<date-calendar>` |
| Editing a date in a form | `<date-picker>` |
| Choosing the start and end of a period | `<date-picker range>` |
| Choosing a date and a time | `<date-picker>` with a native time input |
| Choosing an available appointment time | [`@lekoala/slot-picker`](CALENDAR-INTEGRATION.md#choosing-an-appointment-slot) |
| Navigating an event agenda from a mini month | `<date-calendar selection="none">` + `<calendar-view>` |
| Saving space above an agenda | [Collapse the mini calendar to the focused week](CALENDAR-INTEGRATION.md#collapse-to-the-focused-week) |
| Displaying and interacting with scheduled events | `<calendar-view>` |
| Arbitrary multi-date selection, adjacent months, inline range selection or a week strip with weekly paging | No built-in equivalent |

## 1. Install and initialize

For an inline calendar or a form field:

```sh
npm install @lekoala/date-picker
```

For scheduling, install the additional package and its Temporal peer:

```sh
npm install @lekoala/calendar temporal-polyfill
```

The following examples use ESM with a bundler. For CDN and standalone
distributions, see each package's README.

### Vanilla Calendar Pro

```html
<div id="picker"></div>
```

```js
import { Calendar } from "vanilla-calendar-pro";
import "vanilla-calendar-pro/styles/core.css";

new Calendar("#picker", {
  locale: "en-GB",
  selectedDates: ["2026-09-10"],
  selectedMonth: 8, // zero-based
  selectedYear: 2026,
  firstWeekday: 1,
  onClickDate(self) {
    console.log(self.context.selectedDates);
  },
}).init();
```

### LeKoala inline date calendar

```html
<date-calendar id="picker"
  locale="en-GB"
  value="2026-09-10"
  display="2026-09"
  first-day="1"></date-calendar>
```

```js
import "@lekoala/date-picker/date-picker.css";
import "@lekoala/date-picker/define";

const picker = document.querySelector("#picker");
picker.addEventListener("datechange", ({ detail }) => {
  console.log(detail.value);
});
```

There is no constructor, `init()` or `destroy()` call. Custom-element
registration is explicit; the element owns its connected/disconnected lifecycle.
Remove it from the DOM to disconnect it. Remove application-owned listeners
when their owning application component is torn down.

The selected value is a canonical `YYYY-MM-DD` string, not an array or a Date.
The displayed month is an independent `YYYY-MM` string. Browsing the calendar
does not implicitly select a date.

## 2. Map configuration and actions

| Vanilla Calendar Pro | LeKoala date picker |
| --- | --- |
| `type: "default"` | `<date-calendar>` (month grid) |
| `type: "month"` / `"year"` | Native header controls navigate; no standalone month/year value selector |
| `type: "week"` | The [compact demo](CALENDAR-INTEGRATION.md#collapse-to-the-focused-week) shows one row. Header arrows and availability loading remain monthly. |
| `type: "multiple"` | No built-in side-by-side months |
| `enableCollapse` | Application-owned button and CSS in the inline demo, including an optional slide animation |
| `enableSwipe` | No built-in swipe navigation |
| `inputMode: true` | `<date-picker>` wrapping an authored text input |
| `openOnFocus` | `open-on-focus` on `<date-picker>` |
| `positionToInput` | `placement` (`top`/`right`/`bottom`/`left` with optional `-start`/`-end`, default `bottom-end`, RTL-aware alignment, flips/shifts to fit the viewport) |
| `selectionDatesMode: "single"` | `selection="single"` (default inline) |
| `selectionDatesMode: false` | `selection="none"` for navigation; use an activation veto if activation must also be forbidden |
| `selectionDatesMode: "multiple-ranged"` | `<date-picker range>` for two form bounds; different UX |
| `selectionDatesMode: "multiple"` | No built-in multiple selection |
| `selectedDates` | `value` or `range`; no array-valued field |
| `selectedMonth`, `selectedYear` | `display="YYYY-MM"` on the inline calendar |
| `firstWeekday` | `first-day` on the inline calendar, 0=Sunday, 1=Monday |
| `locale` | `locale`, plus message dictionaries for fixed labels |
| `displayDateMin/Max` | `min/max` constrain activation (see bounds below) |
| `dateMin/Max` | No separate displayed-date-bound contract equivalent |
| `disableDates`, `disableWeekdays` | `isDateDisabled(date)` or `dateState(date, sourceState)` |
| `enableDates`, `disableAllDates` | Application predicate or explicit source metadata |
| `enableWeekNumbers` | `show-week-numbers`, ISO Monday-first only |
| `popups`, `onCreateDateEls` | `renderDay` and accessible `description`; no built-in popup API |
| `selectedTheme`, `themeAttrDetect`, `styles` | Host stylesheet, CSS tokens (`--dp-*`), control classes |
| `layouts` | No internal template replacement |
| `set()` / `update()` | Assign documented attributes/properties; no general reset operation |
| `show()` / `hide()` | Same method names on the popup `<date-picker>` |
| `onClickDate` | `dateactivate` (request) or `datechange` (committed change) |
| `onChangeToInput` | `valuechange`, or native input/change events as appropriate |
| `onClickArrow`, `onClickMonth`, `onClickYear` | `displaychange` if the intent is to observe navigation |
| `onShow`, `onHide` | `open`, `close` on `<date-picker>` |
| `onClickWeekNumber` | `show-week-numbers week-actions` and [`weekactivate`](API.md#weekactivate) on a Monday-first inline calendar (unreleased) |
| `onClickWeekDay` | No equivalent interactive weekday header callback |

Do not mechanically map `dateMin` to `min`: Vanilla Calendar Pro distinguishes
dates that are not rendered from dates that are rendered but disabled.
LeKoala's documented bounds constrain activation, not an independently
configurable display domain.

`dateactivate` is a cancelable request, fired before selection. It is not a
notification; only read its detail or cancel it. For committed changes use
`datechange` (inline) and `valuechange` (form picker). Clicking an already
selected date is not necessarily a change. For user intent even when the
value does not change, observe `dateactivate`.

## 3. Migrate an input

Vanilla Calendar Pro can open around an input and leaves applications to
choose how selected dates and times are written back. The LeKoala picker owns
the editing/formatting and canonical form-value contract.

```html
<form>
  <label for="arrival">Arrival</label>
  <date-picker id="arrival-picker"
    locale="en-GB"
    value="2026-09-10"
    min="2026-09-01"
    max="2026-12-31">
    <input id="arrival" name="arrival" required>
  </date-picker>
  <button type="submit">Continue</button>
</form>
```

```js
import "@lekoala/date-picker/date-picker.css";
import "@lekoala/date-picker/define";

const picker = document.querySelector("#arrival-picker");
picker.addEventListener("valuechange", () => {
  console.log(picker.value);
});
```

The user sees a localized numeric date, but the enhanced form submits
`arrival=2026-09-10`. No `onChangeToInput` callback or second manually managed
hidden field is needed. Entered text is a draft until committed and valid.
Do not write directly to the enhanced visible input or attach another date
mask; assign `picker.value` instead.

Native disabled/readonly, form reset and constraint validation contracts are
documented in the [date-picker API](API.md).
Without native Popover support the input is left usable, but canonical ISO
submission and localized validation require enhancement. Check the browser
floor before migration; Vanilla Calendar Pro supports older engines.

## 4. Availability rules and date annotations

Keep date rules in one place. For example, weekends and a closure period
can be disabled without expanding every day into an array, using canonical
ISO strings and the date-picker civil helpers:

```js
import { dates } from "@lekoala/date-picker";

const closed = { start: "2026-09-14", end: "2026-09-18" };
const allowed = new Set(["2026-09-19"]); // explicit exception

picker.isDateDisabled = (date) => {
  // ISO comparisons are safe for canonical YYYY-MM-DD values.
  const day = dates.dayOfWeek(date);
  return day === 0 || day === 6 ||
    (date >= closed.start && date <= closed.end);
};

picker.dateState = (date, sourceState) => ({
  ...sourceState,
  ...(allowed.has(date) ? { enabled: true } : {}),
});
```

Here the explicit exception can lift the generic predicate, but it never
bypasses hard min/max or a resolved disabled state. This is intentionally
stricter than some Vanilla Calendar Pro override combinations. Port your
actual precedence policy rather than copying options one by one.

For an allow-list only, use a predicate such as
`date => !allowed.has(date)` instead. For server-owned availability use an
abortable source, rather than doing network work in a per-day render hook:

```js
picker.source = async ({ start, end }, { signal }) => {
  const params = new URLSearchParams({ start, end });
  const response = await fetch(`/api/day-state?${params}`, { signal });
  if (!response.ok) throw new Error("Could not load availability");
  return response.json();
};
```

Example response (include records for all relevant days, with your explicit
availability policy):

```json
{
  "dates": {
    "2026-09-10": { "description": "Open", "available": true },
    "2026-09-11": { "disabled": true, "description": "Closed" }
  }
}
```

```js
picker.renderDay = (_date, state) => {
  if (!state.available) return null;
  const marker = document.createElement("span");
  marker.className = "available-marker";
  marker.textContent = "•";
  return marker;
};
```

Use the description for accessible meaning: visual decoration is
non-interactive and hidden from assistive technologies. Do not replace grid
cells or inject HTML strings. A custom tooltip or details surface remains
application-owned.

The source is range-scoped and abortable. An unloaded day cannot be activated;
programmatic callers should explicitly await `ensureDate(date)` on the inline
calendar and then call `activateDate(date)` if activation is still wanted.
Loading does not replay a previously attempted selection.

## 5. Ranges, dates and times are distinct models

A continuous period with two editable bounds maps to the range picker:

```html
<date-picker id="period" range locale="en-GB">
  <input data-range-start name="start" aria-label="Start" required>
  <input data-range-end name="end" aria-label="End" required>
</date-picker>
```

```js
const period = document.querySelector("#period");
period.range = { start: "2026-09-10", end: "2026-09-13" };
period.addEventListener("rangechange", ({ detail }) => {
  console.log(detail.start, detail.end);
});
```

The two inputs share one popup. They submit two civil dates, not a list of
every selected day. Typed bounds can be temporarily incomplete or inverted,
while calendar activation maintains an ordered range.

Do not assume the picker enforces Vanilla Calendar Pro's
`disableDatesGaps` behavior. Endpoint validity is not proof that every
interior day is available. If uninterrupted availability is required, validate
the entire interval in application/server logic with the relevant data.

For a presentation-only range on an inline calendar:

```js
const mini = document.querySelector("date-calendar");
mini.highlightedRange = { start: "2026-09-10", end: "2026-09-13" };
```

This paints a band; it is **not** a range selection interaction or a form value.

For one civil date and time:

```html
<date-picker>
  <input name="booking[date]" aria-label="Date" required>
  <input type="time" data-time-start name="booking[time]"
    aria-label="Time" min="09:00" max="17:00" step="900" required>
</date-picker>
```

`step` is in seconds; 900 requests 15-minute granularity. Native controls
determine the actual time-selection UI. Do not expect a custom 12/24-hour
time picker or identical minute/hour controls.

The application owns the combination of date, time and time zone. The range
picker does not currently integrate time companions in range mode. Separate
native controls plus application validation are an alternative if needed.

## 6. Keep mini-calendar navigation separate from scheduling

If Vanilla Calendar Pro drives an existing agenda, replace it with an inline
navigator, not the scheduler's month view.

```html
<date-calendar id="mini" display="2026-09"
  selection="none" fixed-weeks show-week-numbers></date-calendar>
<calendar-view id="agenda" view="week" date="2026-09-10"></calendar-view>
```

```js
import "@lekoala/date-picker/date-picker.css";
import "@lekoala/date-picker/define";
import "@lekoala/calendar/calendar.css";
import "@lekoala/calendar/define";

const mini = document.querySelector("#mini");
const agenda = document.querySelector("#agenda");

agenda.configure({ timeZone: "Europe/Brussels", firstDay: 1 });
mini.setAttribute("first-day", "1");

mini.addEventListener("dateactivate", ({ detail }) => {
  void agenda.gotoDate(detail.date);
});

let anchor = agenda.date.toString();
function syncMini() {
  const next = agenda.date.toString();
  if (next === anchor) return;
  anchor = next;
  mini.display = anchor.slice(0, 7);
}

agenda.addEventListener("calendar:render", syncMini);
```

The anchor guard prevents an unrelated event refresh from pulling the mini
calendar back while the user is browsing another month. The mini grid owns
keyboard focus; the agenda owns the displayed date; neither needs a duplicate
selected form value. Use `dateState` / `renderDay` if you want to decorate
the current agenda anchor or active week.

To open an ISO week in the agenda, add `week-actions` to the inline calendar
above and listen for [`weekactivate`](API.md#weekactivate). The event provides
the Monday and Sunday dates, ISO week number and week year. The application
can navigate to Monday without selecting a day or changing a form field.

```js
mini.addEventListener("weekactivate", ({ detail }) => {
  void agenda.gotoDate(detail.start);
});
```

For a shorter navigator, see the [collapse recipe](CALENDAR-INTEGRATION.md#collapse-to-the-focused-week).
The demo slides six fixed rows behind the weekday headings until only the
focused week remains. The CSS relies on internal table structure. Recheck
its selectors when upgrading.

See [RECIPES.md](https://github.com/lekoala/calendar/blob/master/docs/RECIPES.md) for more composition patterns.

## 7. When annotations become actual events

Date annotations are not automatically scheduled events. If the application
has real items with start and end times, use a scheduler:

```html
<calendar-view id="schedule" view="week" date="2026-09-10"></calendar-view>
```

```js
import "@lekoala/calendar/calendar.css";
import "@lekoala/calendar/define";

const schedule = document.querySelector("#schedule");
schedule.configure({ timeZone: "Europe/Brussels" });

schedule.events = [
  {
    id: "meeting-1",
    title: "Room booking",
    start: "2026-09-10T09:00:00+02:00[Europe/Brussels]",
    end: "2026-09-10T10:00:00+02:00[Europe/Brussels]",
  },
  {
    id: "maintenance-1",
    title: "Maintenance",
    allDay: true,
    start: "2026-09-12",
    end: "2026-09-13",
  },
];

schedule.addEventListener("calendar:eventclick", ({ detail }) => {
  console.log(detail.event.id);
});
```

All-day bounds are half-open: `[start, end)`. If an existing picker stores
both selected endpoints inclusively, convert the final endpoint by adding
one **civil day** (only if the business meaning is indeed inclusive):

```js
import { Temporal } from "temporal-polyfill";

const exclusiveEnd = Temporal.PlainDate.from("2026-09-13")
  .add({ days: 1 }).toString(); // 2026-09-14
```

Never turn a civil day into a fixed 24-hour duration. Timed event inputs
require an explicit named timezone and offset (or Temporal.ZonedDateTime).
Keep a date-only value as a date until an actual timed event has been defined.

The scheduler adds timed selection, event move/resize, resource columns,
background ranges, month/list summaries and range-scoped event sources.
It does not own your toolbar, booking form, recurrence or persistence.
See [MIGRATING_FROM_FULLCALENDAR.md](https://github.com/lekoala/calendar/blob/master/docs/MIGRATING_FROM_FULLCALENDAR.md) and
[FOUNDATIONS.md](https://github.com/lekoala/calendar/blob/master/docs/FOUNDATIONS.md) for the full model.

## 8. Know what you are leaving behind

If you only need clickable ISO week numbers or a shorter inline navigator,
[section 6](#6-keep-mini-calendar-navigation-separate-from-scheduling) covers both.
Keep Vanilla Calendar Pro if you depend on any of the following features:

- multi-select and inline multiple-ranged selection without form fields;
- multiple months displayed together;
- a dedicated week view with arrows that step by seven days;
- a built-in collapse control, drag-to-collapse, swipe or animated period navigation;
- dedicated month/year-only selection;
- clickable weekday headings such as Monday or Tuesday;
- rich built-in day popups, range tooltips, arbitrary internal layouts;
- the custom time picker and broad legacy-browser support.

## 9. Migration checklist

- [ ] Choose the date-selection, navigation or scheduling primitive.
- [ ] Normalize existing date values to canonical civil strings.
- [ ] Decide whether a range represents inclusive dates or an exclusive end.
- [ ] Replace imperative lifecycle and callbacks with element APIs and DOM events.
- [ ] Preserve independent display, keyboard focus and committed selection.
- [ ] Port bounds and availability precedence; test unloaded and failed data.
- [ ] Test typing, reset, disabled/readonly, submission and keyboard operation.
- [ ] Test month/year transitions, locale, RTL, narrow screens and DST where relevant.
- [ ] Replace custom day markup with supported decoration hooks.
- [ ] Verify missing features and the browser support floor before removing the old package.

## References

- [Vanilla Calendar Pro settings](https://vanilla-calendar.pro/docs/reference/settings)
- [Vanilla Calendar Pro actions](https://vanilla-calendar.pro/docs/reference/actions)
- [Vanilla Calendar Pro methods](https://vanilla-calendar.pro/docs/reference/methods)
- Vanilla Calendar Pro 3.4.3 extensions: [week view](https://github.com/uvarov-frontend/vanilla-calendar-pro/blob/d974dc46dfc58796b32af601cd78a066dd2ad1c8/docs/en/learn/type-week.mdx), [collapse](https://github.com/uvarov-frontend/vanilla-calendar-pro/blob/d974dc46dfc58796b32af601cd78a066dd2ad1c8/docs/en/learn/additional-features-collapse.mdx), [swipe](https://github.com/uvarov-frontend/vanilla-calendar-pro/blob/d974dc46dfc58796b32af601cd78a066dd2ad1c8/docs/en/learn/additional-features-swipe.mdx)
- [@lekoala/date-picker](https://github.com/lekoala/date-picker)
- [date-picker API](API.md)
- [Calendar integration](CALENDAR-INTEGRATION.md)
- [@lekoala/calendar](https://github.com/lekoala/calendar)
- [Live scheduler showcase](https://lekoala.github.io/calendar/demo/showcase.html)
