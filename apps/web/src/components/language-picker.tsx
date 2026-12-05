"use client";

import { ChevronDown, Globe2 } from "lucide-react";
import type { Locale } from "@/model";
import { PickerOptions, PickerPopup, usePicker } from "./pickers";
import { useLocale, useWords } from "./ui";

const languages = [
  { value: "ru", short: "RU", label: "Русский", lang: "ru" },
  { value: "kk", short: "ҚАЗ", label: "Қазақша", lang: "kk" },
  { value: "en", short: "EN", label: "English", lang: "en" }
] as const;

export function LanguagePicker({ change }: { change: (locale: Locale) => void }) {
  const locale = useLocale(), t = useWords();
  const picker = usePicker();
  const selected = languages.find(language => language.value === locale) ?? languages[0];

  return <div className="language-picker">
    <button ref={picker.trigger} type="button" className="picker-trigger language-trigger" aria-haspopup="menu" aria-expanded={picker.open}
      aria-controls={picker.open ? picker.id : undefined} aria-label={t("chooseLanguage") + " · " + selected.label}
      onClick={picker.toggle} onKeyDown={event => {
        if (!picker.open && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); picker.show(); }
      }}>
      <Globe2 size={18} aria-hidden="true"/><span>{selected.short}</span><ChevronDown size={14} aria-hidden="true"/>
    </button>
    {picker.open && <PickerPopup id={picker.id} trigger={picker.trigger} close={picker.close} className="language-menu" alignEnd>
      <PickerOptions menu label={t("chooseLanguage")} options={languages} value={locale}
        select={next => { change(next); picker.close(); }}/>
    </PickerPopup>}
  </div>;
}
