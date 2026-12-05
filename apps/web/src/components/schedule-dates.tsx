"use client";

import { useState, type ReactNode } from "react";
import { localInputDate } from "./words";
import { useWords } from "./ui";
import { DatePicker, TimePicker } from "./date-time-pickers";

function DateTimeField({ label, hint, value, today, change, minimum, children }: {
  label: string; hint: string; value: string; today: string; change: (value: string) => void;
  minimum?: string; children: ReactNode
}) {
  const t = useWords();
  const [day = "", time = ""] = value.split("T");
  return <fieldset className="schedule-date-card">
    <legend>{label}</legend>
    <p className="schedule-date-hint">{hint}</p>
    <div className="date-shortcuts">{children}</div>
    <div className="date-time-fields">
      <DatePicker label={t("calendarDay")} value={day} today={today} minimum={minimum}
        change={next => change(next + "T" + time)}/>
      <TimePicker label={t("calendarTime")} value={time} change={next => change(day + "T" + next)}/>
    </div>
  </fieldset>;
}

export function ScheduleDates({ drawAt, handoffAt, zone, changeDraw, changeHandoff }: {
  drawAt: string; handoffAt: string; zone: string;
  changeDraw: (value: string) => void; changeHandoff: (value: string) => void
}) {
  const t = useWords();
  const [nowPreset, setNowPreset] = useState(() => localInputDate(Date.now(), zone));
  const today = localInputDate(Date.now(), zone).slice(0, 10);

  function relativeDay(days: number, value: string) {
    const date = new Date(today + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10) + "T" + (value.split("T")[1] || "18:00");
  }

  return <div className="schedule-dates">
    <DateTimeField label={t("drawDate")} hint={t("drawScheduleHint")} value={drawAt} today={today} change={changeDraw}>
      <button type="button" aria-pressed={drawAt === nowPreset} onClick={() => {
        const now = localInputDate(Date.now(), zone);
        setNowPreset(now);
        changeDraw(now);
      }}>{t("scheduleNow")}</button>
      <button type="button" aria-pressed={drawAt === relativeDay(1, drawAt)} onClick={() => changeDraw(relativeDay(1, drawAt))}>{t("scheduleTomorrow")}</button>
    </DateTimeField>
    <DateTimeField label={t("handoffDate")} hint={t("handoffScheduleHint")} value={handoffAt} today={today}
      change={changeHandoff} minimum={drawAt.split("T")[0]}>
      <button type="button" aria-pressed={handoffAt === relativeDay(7, handoffAt)} onClick={() => changeHandoff(relativeDay(7, handoffAt))}>{t("scheduleWeek")}</button>
      <button type="button" aria-pressed={handoffAt === relativeDay(14, handoffAt)} onClick={() => changeHandoff(relativeDay(14, handoffAt))}>{t("scheduleTwoWeeks")}</button>
    </DateTimeField>
  </div>;
}
