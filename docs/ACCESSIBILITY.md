# Accessibility

Accessibility is part of the component contract, not a polish milestone.

Reference patterns:

- WAI-ARIA APG Date Picker Dialog: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/
- WAI-ARIA APG Date Picker Combobox: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-datepicker/
- Grid pattern: https://www.w3.org/WAI/ARIA/apg/patterns/grid/

APG examples are examples, not drop-in production code. This implementation should be tested with real browser/assistive-technology combinations before 0.1.

## Calendar grid

The calendar renders a semantic `<table role="grid">`.

Because the grid role is applied to a table, native `tr`, `th` and `td` elements provide row/column/gridcell semantics. Exactly one date cell has `tabindex="0"`; every other date cell has `tabindex="-1"`.

Selection is represented with `aria-selected="true"` on the selected cell. Today uses `aria-current="date"`.

A business-disabled date uses `aria-disabled="true"`, but remains focusable by arrow keys. This lets a user discover the date and hear its description instead of creating unexplained holes in keyboard navigation.

Weekday headings use visible short labels plus a full `abbr` value.

## Keyboard map

| Key | Calendar action |
| --- | --- |
| Left | previous day |
| Right | next day |
| Up | previous week |
| Down | next week |
| Home | first day of current week |
| End | last day of current week |
| PageUp | same/clamped day in previous month |
| PageDown | same/clamped day in next month |
| Shift+PageUp | same/clamped day in previous year |
| Shift+PageDown | same/clamped day in next year |
| Enter / Space | activate focused date |
| F2 on a day | focus its week button, when available |
| Enter / Space on a week button | activate the week |
| F2 / Escape on a week button | return to the roving day |

With `show-week-numbers week-actions`, each actionable row header contains a native
button named using `messages.week`, the ISO number and week year. Buttons have
`tabindex="-1"`. Provide a visible F2 hint as in the demo, and mention
Fn+F2: many Mac and laptop keyboards reserve F2 for a hardware control. VoiceOver
announces the button's week, year and role. Shortcut discovery, row announcements and
return focus have not been checked with it yet, and nothing with NVDA; the open items are in [AT-CHECKLIST.md](AT-CHECKLIST.md#week-actions).

Moving focus never changes selection. Each cell that actually receives focus dispatches `datefocus`, so an application can follow keyboard navigation without reading internal DOM classes; hover never dispatches it, and assigning `focusedDate` without moving focus stays silent.

A range preview projected onto the band is visual only: it never contributes a range start/end to a day's accessible name, so a proposal is never announced as a committed selection.

An application-owned pointer gesture that moves a range bound must end in the same `activateDate()` + `dateactivate` path as the keyboard: availability is checked and the activation is cancellable, so a pointer gesture cannot bypass the keyboard contract.

## Month/year controls

The month control is a native select and the year control is a native number input. They are easy to discover, keyboard-operable, and do not require nested custom popovers.

## Date picker input

The visible input remains a native text field. It owns:

- focus;
- label association;
- required state;
- browser validation UI;
- typed text.

The picker sets:

- `role="combobox"`;
- `aria-haspopup="dialog"`;
- `aria-expanded`;
- `aria-controls`;
- a format hint through `aria-describedby`.

The calendar button has its own accessible name and includes the selected long date when one exists.

## Popup semantics

The popup is a native manual Popover with `role="dialog"`.

It is not currently modal: the implementation does not inert the rest of the page and does not claim `aria-modal="true"`.

Open behavior:

- the selected date is focused if present;
- otherwise today is focused;
- ArrowDown on the input opens the popup;
- the calendar button opens the popup.

Close behavior:

- date activation commits and returns focus to the input;
- Escape closes;
- outside pointer activation closes.

While the popover is open, `Tab` is **not** trapped: focus leaves the popover to the next focusable element in the page. The popup is non-modal (`aria-modal` absent, the rest of the page stays interactive), so capturing the focus the way a modal dialog does would be incoherent — `Escape` remains the predictable way to close and return focus to the field. This deliberately diverges from Duet Date Picker's internal Tab wrap-around.

Decision for 0.1: the popup stays **non-modal** on every surface, including small/touch screens. A modal variant would need a separate design (focus trap, inert background, explicit close) and a proposal of its own.

## Validation

A typed invalid date uses `setCustomValidity()` on the visible input. A parsed but unavailable date uses a distinct message, and a date outside `min`/`max` has its own (`outOfRangeDate`) so "fix the bound" and "business rule" are not conflated. A date whose availability is still being loaded reports `checkingDate`; the picker leaves `aria-invalid` unset, because it is not an error yet. Like every validity message, it blocks native submission only while the visible input takes part in constraint validation: a `readonly` or disabled input is barred from it.

The same resolved date state used by the grid is used for manual-entry validation.

`aria-invalid="true"` is set on the visible input when a commit fails, and removed as soon as the user edits the draft again or a value is applied programmatically. It is deliberately not toggled on every keystroke: a half-typed date (`2`, `29/`, `31/02/`) is a normal editing state, while `setCustomValidity` keeps blocking submission until a commit succeeds.

`inputmode="numeric"` is added for numeric date formats unless the author already set one. It is a keyboard hint, not a character restriction: separators are inserted by the component, and pasted drafts with other separators are normalized.

## Forced colors guard (selected day)

Forced colors should not rely on the normal selected-day fill tokens.

When `forced-colors: active`, the selected day and range endpoints switch to a border-based treatment:

- `Canvas` background;
- `CanvasText` foreground;
- `2px Highlight` outer border;
- in-range days keep a `1px Highlight` underline (the range fill is lost and the browser does not know the semantics).

Today keeps a thin `1px Highlight` border while selected carries the wider border, so the two stay distinct through border width. The disabled state relies on the native dimming, verified by capture. The month select hands its caret back to the browser (`appearance: auto`), since the author-drawn gradient is a non-system color.

Guard: re-run the `color-contrast` review and the forced-colors screenshot bundle whenever `--dp-*` styling or day-cell rendering changes.

## Visible focus

A field you supply owns its focus. The component never draws an outline on your `<input>`, so a design-system class keeps its own ring, its invalid color and its focus width — whether the host stylesheet is imported plainly or wrapped in a cascade layer. A bare field keeps the browser's native indicator. To reuse the calendar's focus language on a bare field, one consumer rule is enough:

```css
date-picker > input:focus-visible {
  outline: var(--dp-focus-width) solid var(--dp-focus);
  outline-offset: calc(var(--dp-focus-width) * -1);
}
```

Component-owned controls — header controls with the default `.dp-skin` class, day cells and the trigger — use an inner solid outline. `--dp-focus` defaults to `var(--dp-accent)` and `--dp-focus-width` defaults to `2px`; the inward offset follows the width. Passing your own `controlClasses` hands the header controls back to the application, focus included.

Focus is only ever drawn on a real box. The calendar trigger is a real button painted inside the date field's own box: the field reserves its place with `padding-inline-end` and keeps its border, background and focus ring, so the application's ring wraps the affordance too — no host-level ring, no pseudo-element. When the trigger itself is focused it shows a small inner ring, like the native `input[type=time]` indicator, instead of pretending the whole field is focused.

Day cells keep a 44px target. The hover and single-date selection fills sit 2px inside each edge. The focus outline stays inside the cell and survives forced colors, where shadows disappear and the browser adjusts the outline to a system color. With the default 2px ring, the offset is -2px on ordinary days and range endpoints, and -5px on a selected day to keep the ring inside its inset fill. Selected days and range endpoints use `--dp-accent-fg` for contrast.

Native time companions keep their own application or browser indicator, and a `[range]` bound keeps the one its application draws: the component never joins them, so rings never merge and no neighbour swallows another's focus. In `[range]`, focus follows the active bound rather than the trigger that opened the popup.

Closing returns focus to the control that opened the popover (field or trigger) in single mode.

## Recommended manual test matrix

Beyond what the automated suite covers, the following pairings should be exercised before a broad adoption of 0.1. Results are recorded in [AT-CHECKLIST.md](AT-CHECKLIST.md); the human rows there are still open:

- Windows + Chrome + NVDA;
- Windows + Firefox + NVDA;
- macOS + Safari + VoiceOver;
- iOS Safari + VoiceOver;
- Android Chrome + TalkBack;
- 200% zoom/reflow;
- forced-colors/high contrast;
- keyboard only;
- French and English locale;
- RTL spike before claiming RTL support.
