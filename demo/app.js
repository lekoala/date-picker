import "../src/define.js";
import { dates, linkDateRange } from "../src/index.js";
import ko from "../src/locales/ko.js";

const inline = document.getElementById("inline");
const inlineState = document.getElementById("inline-state");
inline.addEventListener("datechange", (event) => {
  inlineState.textContent = `value: ${event.detail.value}; display: ${inline.display}; focused: ${inline.focusedDate}`;
});

const form = document.getElementById("simple-form");
const formState = document.getElementById("form-state");
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  formState.textContent = `submitted date=${data.get("date")}`;
});

// Exotic-format field: the locale drives the editable text ("2026. 09. 06." for
// ko-KR), while the submitted value stays canonical YYYY-MM-DD. Its control
// labels are localized too, which is why it loads the Korean dictionary.
const koreanPicker = document.getElementById("korean-picker");
koreanPicker.messages = ko;
const koreanForm = document.getElementById("korean-form");
const koreanState = document.getElementById("korean-state");
koreanForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(koreanForm);
  koreanState.textContent = `submitted date=${data.get("date")} ; display=${koreanPicker.input.value}`;
});

// One canonical value, two displays: the locale decides the visible text, the
// submitted value stays YYYY-MM-DD in both fields.
const formatForm = document.getElementById("format-form");
const formatState = document.getElementById("format-state");
const formatPickers = [
  document.getElementById("format-local-picker"),
  document.getElementById("format-iso-picker"),
];
for (const picker of formatPickers) {
  picker.addEventListener("valuechange", (event) => {
    for (const other of formatPickers) other.value = event.detail.value;
  });
}
formatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(formatForm);
  formatState.textContent = `submitted local=${data.get("local")} iso=${data.get("iso")} — same canonical value`;
});

const timeForm = document.getElementById("time-form");
const timeState = document.getElementById("time-state");
timeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(timeForm);
  timeState.textContent = `submitted date=${data.get("date")} from=${data.get("from")} to=${data.get("to")}`;
});

const soloForm = document.getElementById("solo-form");
const soloState = document.getElementById("solo-state");
// Application-owned composition: the picker posts a civil date and a native
// time separately; the ISO datetime is composed here, never in the package.
soloForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(soloForm);
  const date = data.get("date");
  const time = data.get("time");
  document.getElementById("solo-datetime").value = date && time ? `${date}T${time}` : "";
  soloState.textContent = `submitted appointment=${new FormData(soloForm).get("appointment") || "—"}`;
});

const constrained = document.getElementById("constrained");
constrained.isDateDisabled = (date) => [0, 6].includes(dates.dayOfWeek(date));
constrained.dateState = (date) => ({
  enabled: date === "2026-09-12" ? true : undefined,
  description:
    date === "2026-09-12"
      ? "Special opening"
      : [0, 6].includes(dates.dayOfWeek(date))
        ? "Office closed"
        : "Available",
});

const stayCalendar = document.getElementById("stay-calendar");
const stayState = document.getElementById("stay-state");
let stayRange = { start: "", end: "" };
stayCalendar.addEventListener("dateactivate", (event) => {
  const { date } = event.detail;
  if (!stayRange.start || stayRange.end) stayRange = { start: date, end: "" };
  else if (dates.compareDates(date, stayRange.start) < 0) stayRange = { start: date, end: "" };
  else stayRange = { start: stayRange.start, end: date };
  stayCalendar.highlightedRange = stayRange;
  stayState.textContent = `highlightedRange: ${stayRange.start || "—"} → ${stayRange.end || "…"}`;
});

const stayPicker = document.getElementById("stay-picker");
const stayPickerState = document.getElementById("stay-picker-state");
function updateStayPicker() {
  const range = stayPicker.range || { start: "", end: "" };
  stayPickerState.textContent = `range: ${range.start || "—"} → ${range.end || "—"}`;
}
stayPicker.addEventListener("rangechange", updateStayPicker);
updateStayPicker();

const start = document.getElementById("start-picker");
const end = document.getElementById("end-picker");
const rangeState = document.getElementById("range-state");
linkDateRange(start, end);
function updateRange() {
  rangeState.textContent = `start=${start.value || "—"}; end=${end.value || "—"}; effective end.min=${end.min || "—"}; start.max=${start.max || "—"}`;
}
start.addEventListener("valuechange", updateRange);
end.addEventListener("valuechange", updateRange);
updateRange();

const availability = document.getElementById("availability");
availability.source = async ({ start, end }, { signal }) => {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, 80);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
  const states = {};
  for (let date = start; dates.compareDates(date, end) <= 0; date = dates.addDays(date, 1)) {
    const day = Number(date.slice(8, 10));
    if (day % 3 === 0)
      states[date] = {
        morning: true,
        afternoon: true,
        description: "Available morning and afternoon",
      };
    else if (day % 2 === 0)
      states[date] = { morning: true, afternoon: false, description: "Available in the morning" };
  }
  return { dates: states };
};
availability.renderDay = (_date, state) => {
  if (!state.morning && !state.afternoon) return "";
  const span = document.createElement("span");
  span.className = "availability";
  if (state.morning) span.append(document.createElement("i"));
  if (state.afternoon) span.append(document.createElement("i"));
  return span;
};

const weeks = document.getElementById("weeks");
function highlightWeek({ start, end, week, weekYear }) {
  weeks.highlightedRange = { start, end };
  document.getElementById("weeks-state").textContent = `Week ${week}, ${weekYear} · ${start} → ${end}`;
}
weeks.addEventListener("weekactivate", (event) => highlightWeek(event.detail));
highlightWeek({ start: "2026-12-14", end: "2026-12-20", week: 51, weekYear: 2026 });

const mini = document.getElementById("mini");
const miniToggle = document.getElementById("mini-toggle");
miniToggle.addEventListener("click", () => {
  const expand = miniToggle.ariaExpanded !== "true";
  miniToggle.ariaExpanded = String(expand);
  miniToggle.ariaLabel = expand ? "Show only the focused week" : "Show the full month";
});
const agenda = document.getElementById("agenda");
let anchorDate = agenda.getAttribute("date");
// Start on the agenda's week without moving DOM focus.
mini.focusDate(anchorDate, { moveFocus: false });
mini.dateState = (date) => ({
  description: date === anchorDate ? "Date shown in the agenda" : "Go to this date",
  anchor: date === anchorDate,
});
mini.renderDay = (date, state) => {
  const day = Number(date.slice(8, 10));
  const isDot = day % 5 === 0;
  const isClosed = day % 7 === 0;
  if (!state.anchor && !isDot && !isClosed) return "";
  const span = document.createElement("span");
  span.className = "availability";
  if (isDot || isClosed) {
    const dot = document.createElement("i");
    if (isClosed) dot.className = "closed";
    span.append(dot);
  }
  if (state.anchor) {
    const marker = document.createElement("i");
    marker.className = "anchor";
    span.append(marker);
  }
  return span;
};
mini.addEventListener("dateactivate", (event) => {
  agenda.gotoDate(event.detail.date);
});
agenda.addEventListener("calendar:datechange", (event) => {
  anchorDate = event.detail.date.toString();
  // Refresh the marker even for a move within the same month.
  mini.display = anchorDate.slice(0, 7);
  if (miniToggle.ariaExpanded === "false" && !mini.matches(":focus-within")) {
    mini.focusedDate = anchorDate;
  }
});
