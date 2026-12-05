"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";
import { PickerOptions, PickerPopup, usePicker } from "./pickers";
import { Button, IconButton, useLocale, useWords } from "./ui";

function toDate(key: string) { return new Date(key + "T12:00:00Z"); }
function dateKey(date: Date) { return date.toISOString().slice(0, 10); }
function startOfWeek(date: Date) { return (date.getUTCDay() + 6) % 7; }

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addMonths(date: Date, months: number) {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCMonth(next.getUTCMonth() + months + 1, 0);
  next.setUTCDate(Math.min(day, next.getUTCDate()));
  return next;
}

function Calendar({ value, today, minimum, select }: {
  value: string; today: string; minimum?: string; select: (date: string) => void;
}) {
  const t = useWords(), locale = useLocale();
  const seed = value || today;
  const [cursor, setCursor] = useState(minimum && seed < minimum ? minimum : seed);
  const focusDay = useRef(false);
  const current = useRef<HTMLButtonElement>(null);
  const at = toDate(cursor);
  const first = new Date(at);
  first.setUTCDate(1);
  const start = addDays(first, -startOfWeek(first));
  const previous = addDays(first, -1);
  const title = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const weekdayFull = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const spoken = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });

  useLayoutEffect(() => {
    if (focusDay.current) {
      focusDay.current = false;
      current.current?.focus({ preventScroll: true });
    }
  }, [cursor]);

  function move(date: Date, keyboard = false) {
    const key = dateKey(date);
    const next = minimum && key < minimum ? minimum : key;
    if (next === cursor) return;
    focusDay.current = keyboard;
    setCursor(next);
  }

  function navigate(event: KeyboardEvent) {
    let next: Date;
    switch (event.key) {
      case "ArrowLeft": next = addDays(at, -1); break;
      case "ArrowRight": next = addDays(at, 1); break;
      case "ArrowUp": next = addDays(at, -7); break;
      case "ArrowDown": next = addDays(at, 7); break;
      case "Home": next = addDays(at, -startOfWeek(at)); break;
      case "End": next = addDays(at, 6 - startOfWeek(at)); break;
      case "PageUp": next = addMonths(at, event.shiftKey ? -12 : -1); break;
      case "PageDown": next = addMonths(at, event.shiftKey ? 12 : 1); break;
      default: return;
    }
    event.preventDefault();
    move(next, true);
  }

  return <div className="picker-calendar">
    <div className="calendar-heading">
      <IconButton label={t("previousMonth")} disabled={Boolean(minimum && dateKey(previous) < minimum)}
        onClick={() => move(addMonths(at, -1))}><ChevronLeft size={19}/></IconButton>
      <strong aria-live="polite">{title.format(at)}</strong>
      <IconButton label={t("nextMonth")} onClick={() => move(addMonths(at, 1))}><ChevronRight size={19}/></IconButton>
    </div>
    <div role="grid" aria-label={title.format(at)} onKeyDown={navigate}>
      <div className="calendar-row calendar-weekdays" role="row">
        {Array.from({ length: 7 }, (_, i) => {
          const day = addDays(start, i);
          return <span key={i} role="columnheader" aria-label={weekdayFull.format(day)}>{weekday.format(day)}</span>;
        })}
      </div>
      {Array.from({ length: 6 }, (_, week) => <div className="calendar-row" role="row" key={week}>
        {Array.from({ length: 7 }, (_, index) => {
          const day = addDays(start, week * 7 + index);
          const key = dateKey(day);
          const active = key === cursor;
          return <div role="gridcell" aria-selected={key === value} key={key}>
            <button type="button" ref={active ? current : undefined} data-picker-focus={active ? "" : undefined}
              className="calendar-day" aria-label={spoken.format(day)} aria-current={key === today ? "date" : undefined}
              data-outside={day.getUTCMonth() !== at.getUTCMonth() || undefined} tabIndex={active ? 0 : -1}
              disabled={Boolean(minimum && key < minimum)} onClick={() => select(key)}>{day.getUTCDate()}</button>
          </div>;
        })}
      </div>)}
    </div>
    <div className="calendar-footer">
      <Button variant="quiet" disabled={Boolean(minimum && today < minimum)} onClick={() => select(today)}>{t("calendarToday")}</Button>
    </div>
  </div>;
}

export function DatePicker({ label, value, today, minimum, change }: {
  label: string; value: string; today: string; minimum?: string; change: (date: string) => void;
}) {
  const locale = useLocale();
  const picker = usePicker();
  const formatted = value && new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC"
  }).format(toDate(value));
  return <div className="picker-field">
    <span className="picker-label" id={picker.id + "-label"}>{label}</span>
    <button type="button" className="picker-trigger" ref={picker.trigger} aria-expanded={picker.open} aria-haspopup="dialog"
      aria-controls={picker.open ? picker.id : undefined} aria-labelledby={picker.id + "-label " + picker.id + "-value"}
      onClick={picker.toggle}>
      <span id={picker.id + "-value"}>{formatted}</span><CalendarDays size={17} aria-hidden="true"/>
    </button>
    {picker.open && <PickerPopup id={picker.id} trigger={picker.trigger} close={picker.close} className="calendar-popup">
      <div role="dialog" aria-labelledby={picker.id + "-label"}>
        <Calendar value={value} today={today} minimum={minimum} select={next => { change(next); picker.close(); }}/>
      </div>
    </PickerPopup>}
  </div>;
}

function clockOptions(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const value = String(index).padStart(2, "0");
    return { value, label: value };
  });
}
const hours = clockOptions(24);
const minutes = clockOptions(60);

function TimeOptions({ value, labelId, submit }: { value: string; labelId: string; submit: (time: string) => void }) {
  const t = useWords();
  const [selectedHour, setHour] = useState(value.slice(0, 2) || "00");
  const [selectedMinute, setMinute] = useState(value.slice(3, 5) || "00");
  return <div className="picker-time" role="dialog" aria-labelledby={labelId}>
    <div className="time-columns">
      <div><span>{t("timeHours")}</span>
        <PickerOptions options={hours} value={selectedHour} select={setHour} label={t("timeHours")} compact/>
      </div>
      <div><span>{t("timeMinutes")}</span>
        <PickerOptions options={minutes} value={selectedMinute} select={setMinute} label={t("timeMinutes")} compact initialFocus={false}/>
      </div>
    </div>
    <Button variant="secondary" onClick={() => submit(selectedHour + ":" + selectedMinute)}>{t("confirm")}</Button>
  </div>;
}

export function TimePicker({ label, value, change }: { label: string; value: string; change: (time: string) => void }) {
  const picker = usePicker();
  const labelId = picker.id + "-label";
  return <div className="picker-field">
    <span className="picker-label" id={labelId}>{label}</span>
    <button type="button" className="picker-trigger" ref={picker.trigger} aria-expanded={picker.open} aria-haspopup="dialog"
      aria-controls={picker.open ? picker.id : undefined} aria-labelledby={labelId + " " + picker.id + "-value"} onClick={picker.toggle}>
      <span id={picker.id + "-value"}>{value}</span><Clock3 size={17} aria-hidden="true"/>
    </button>
    {picker.open && <PickerPopup id={picker.id} trigger={picker.trigger} close={picker.close} className="time-popup">
      <TimeOptions value={value} labelId={labelId} submit={next => { change(next); picker.close(); }}/>
    </PickerPopup>}
  </div>;
}
