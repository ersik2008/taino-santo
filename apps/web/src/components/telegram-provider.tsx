"use client";

import Script from "next/script";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { telegramDestination } from "@/telegram/links";
import { Button, Language, Notice, useWords } from "./ui";
import type { Bootstrap, Locale } from "@/model";
import { PRIVACY_VERSION } from "@/privacy";
import { PrivacyConsent } from "./privacy-choice";

export type TelegramApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  isVersionAtLeast: (version: string) => boolean;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  openTelegramLink: (url: string) => void;
  requestWriteAccess: (callback: (allowed: boolean) => void) => void;
  BackButton: { show: () => void; hide: () => void; onClick: (callback: () => void) => void; offClick: (callback: () => void) => void };
};
declare global { interface Window { Telegram?: { WebApp?: TelegramApp } } }

const Telegram = createContext<{ app: TelegramApp | null; bot: string; takeBootstrap: () => Bootstrap | null }>({ app: null, bot: "", takeBootstrap: () => null });
export function useTelegram() { return useContext(Telegram); }

export function TelegramProvider({ children, botUsername = "" }: { children: ReactNode; botUsername?: string }) {
  const router = useRouter();
  const path = usePathname();
  const t = useWords();
  const [needed, setNeeded] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [consentNeeded,setConsentNeeded] = useState(false);
  const [miniLocale,setMiniLocale] = useState<Locale>("ru");
  const consentGiven = useRef(false);
  const legal = path === "/privacy" || path === "/data-processing";
  const [app, setApp] = useState<TelegramApp | null>(null);
  const [bot, setBot] = useState(botUsername);
  const pending = useRef(false);
  const boot = useRef<Bootstrap | null>(null);
  const takeBootstrap = useCallback(() => { const value = boot.current; boot.current = null; return value; }, []);

  const initialize = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setError("");
    const webApp = window.Telegram?.WebApp;
    const query = new URLSearchParams(window.location.search);
    const fallback = telegramDestination(query.get("start"));
    try {
      if (!webApp?.initData) {
        if (window.location.pathname === "/mini") router.replace(fallback);
        setReady(true);
        return;
      }
      webApp.ready();
      webApp.expand();
      let agreed = consentGiven.current;
      try { agreed ||= localStorage.getItem("taino-privacy-version") === PRIVACY_VERSION; } catch {}
      if (!agreed) {
        try {
          const language = JSON.parse(new URLSearchParams(webApp.initData).get("user") || "{}").language_code;
          setMiniLocale(typeof language === "string" && language.startsWith("kk") ? "kk" : typeof language === "string" && language.startsWith("en") ? "en" : "ru");
        } catch {}
        setConsentNeeded(true); return;
      }
      if (webApp.isVersionAtLeast("6.1")) {
        webApp.setHeaderColor("#f7faff");
        webApp.setBackgroundColor("#eef5ff");
      }
      let lastGroup: string | null = null;
      try { lastGroup = localStorage.getItem("taino-last-group"); } catch {}
      const response = await fetch("/api/telegram/session", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ initData: webApp.initData, privacyVersion:PRIVACY_VERSION, start: query.get("start"), lastGroup })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "unavailable");
      boot.current = data.bootstrap;
      setApp(webApp); setBot(data.bot || "");
      document.documentElement.dataset.telegram = "true";
      const next = data.next !== "/" ? data.next : fallback;
      if (window.location.pathname === "/mini" || next !== "/") router.replace(next);
      setReady(true);
    } catch (error) { setError(error instanceof Error ? error.message : "unavailable"); }
    finally { pending.current = false; }
  }, [router]);

  useEffect(() => {
    const embedded = window.location.pathname === "/mini" || /(?:^#|&)tgWebAppData=/.test(window.location.hash) || Boolean(window.Telegram?.WebApp?.initData);
    if (embedded && !legal) setNeeded(true); else setReady(true);
  }, []);

  useEffect(() => {
    if (!needed || ready || consentNeeded || legal) return;
    const timer = window.setTimeout(() => setError("unavailable"),15000);
    return () => window.clearTimeout(timer);
  }, [needed,ready,consentNeeded,legal]);

  return <Telegram.Provider value={{app,bot,takeBootstrap}}>
    {needed && !legal && <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive"
      onReady={() => void initialize()} onError={() => setError("unavailable")}/>}
    {legal || ready && path !== "/mini" ? children : <main className="page mini-start"><section className="mini-loading">
      <img src="/art/brand-gift-mark.svg" width="76" height="76" alt=""/>
      <h1>{t("appName")}</h1>
      {consentNeeded ? <Language.Provider value={miniLocale}><PrivacyConsent submit={async()=>{
        consentGiven.current = true;
        try {localStorage.setItem("taino-privacy-version",PRIVACY_VERSION);} catch {}
        setConsentNeeded(false);await initialize();
      }}/></Language.Provider> : error ? <><Notice error={error}/><Button onClick={() => void initialize()}>{t("retry")}</Button></> : <><p className="muted">{t("telegramSigningIn")}</p><div className="mini-loading-bar" role="progressbar" aria-label={t("loading")}/></>}
    </section></main>}
  </Telegram.Provider>;
}
