"use client";

import { useState } from "react";
import { Button, errorCode, Notice, useLocale, useWords } from "./ui";

export function PrivacyLinks() {
  const locale = useLocale(), t = useWords();
  return <nav className="privacy-links" aria-label={t("privacyTitle")}>
    <a href={"/privacy?lang="+locale} target="_blank" rel="noreferrer">{t("privacyTitle")}</a>
    <a href={"/data-processing?lang="+locale} target="_blank" rel="noreferrer">{t("processingTitle")}</a>
  </nav>;
}

export function PrivacyCheck({checked,change}: {checked:boolean;change:(value:boolean)=>void}) {
  const t = useWords();
  return <div className="privacy-choice">
    <label><input type="checkbox" checked={checked} onChange={event=>change(event.target.checked)}/><span>{t("privacyAgree")}</span></label>
    <PrivacyLinks/><p className="muted">{t("privacyProviders")}</p>
  </div>;
}

export function PrivacyConsent({submit}: {submit:()=>Promise<void>}) {
  const t = useWords();
  const [agreed,setAgreed] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState("");
  return <form className="stack" onSubmit={event=>{
    event.preventDefault();if (!agreed || busy) return;
    setBusy(true);setError("");
    submit().catch(error=>setError(errorCode(error))).finally(()=>setBusy(false));
  }}>
    <p>{t("privacyIntro")}</p><PrivacyCheck checked={agreed} change={setAgreed}/><Notice error={error}/>
    <Button type="submit" disabled={!agreed} pending={busy}>{t("privacyContinue")}</Button>
  </form>;
}
