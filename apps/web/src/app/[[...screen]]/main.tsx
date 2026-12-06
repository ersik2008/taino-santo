
"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, CalendarDays, ChevronRight, Gift, House, Link2, LogIn, QrCode, Send, Snowflake, UserRound, Volume2, VolumeX } from "lucide-react";
import type { Account, Bootstrap, Group, Invite, Locale } from "@/model";
import { locales } from "@/model";
import { api, Brand, Button, EmptyState, errorCode, FestiveBackground, IconButton, Language, Modal, Notice, PageHeader, Scene, Skeleton, ToastProvider, useLocale, useToast, useWords } from "@/components/ui";
import { LanguagePicker } from "@/components/language-picker";
import { useSound } from "@/components/background-music";
import { useTelegram } from "@/components/telegram-provider";
import { ProfileFields, ScheduleForm, suggestedProfile } from "@/components/forms";
import { parseInvite, Scanner } from "@/components/scanner";
import { ExchangeScreen } from "./exchange-screen";
import { AccountSettings } from "./account";
import { PrivacyCheck, PrivacyConsent, PrivacyLinks } from "@/components/privacy-choice";
import { PRIVACY_VERSION } from "@/privacy";
import { screenFor } from "./routes";

const homeUrl = "/?groups=1";

export function Main() {
  const [locale, setLocale] = useState<Locale>("ru");
  const { enabled: sound, toggle: toggleSound } = useSound();

  useEffect(() => {
    const language = localStorage.getItem("taino-locale") as Locale;
    if (locales.includes(language)) setLocale(language);
    else {
      const browserLanguage = navigator.language.split("-")[0] as Locale;
      if (locales.includes(browserLanguage)) setLocale(browserLanguage);
    }
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  return <Language.Provider value={locale}><ToastProvider><Application
    updateLocale={value => { localStorage.setItem("taino-locale", value); setLocale(value); }}
    sound={sound} toggleSound={toggleSound}
  /></ToastProvider></Language.Provider>;
}

function Application({ updateLocale, sound, toggleSound }: {
  updateLocale: (locale: Locale) => void; sound: boolean; toggleSound: () => void
}) {
  const t = useWords(), router = useRouter(), path = usePathname();
  const appName = t("appName").split(" ");
  const announce = useToast();
  const createdMessage = t("createDone");
  const screen = screenFor(path);
  const home = screen.kind === "home";
  const group = screen.kind === "group" ? screen.id : undefined;
  const invite = screen.kind === "invite" ? screen.code : undefined;
  const { app: telegram, takeBootstrap } = useTelegram();
  const [seed] = useState(() => takeBootstrap());
  const seedPath = useRef(path);
  const useSeed = useRef(Boolean(seed));
  const applyLocale = useRef(updateLocale);
  applyLocale.current = updateLocale;
  const [account, setAccount] = useState<Account | null>(seed?.account ?? null);
  const [initialGroup, setInitialGroup] = useState<Group | null>(seed?.group ?? null);
  const [accountError, setAccountError] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [code, setCode] = useState("");
  const [homeError, setHomeError] = useState("");
  const [groups, setGroups] = useState(seed?.groups ?? []);
  const [homeResolved, setHomeResolved] = useState(false);
  const [retry, setRetry] = useState(0);

  const refreshAccount = useCallback(async () => {
    try {
      const data = await api<Account>("account");
      setAccount(data); setAccountError("");
      if (!data.signedIn) setInitialGroup(null);
    } catch (error) { setAccountError(errorCode(error)); }
  }, []);

  useEffect(() => {
    let stale = false;
    let lastGroup: string | undefined;
    try { lastGroup = localStorage.getItem("taino-last-group") ?? undefined; } catch {}
    if (lastGroup && screenFor("/groups/" + lastGroup).kind !== "group") lastGroup = undefined;
    const initial = useSeed.current && seedPath.current === path && !retry ? seed : null;
    const enterHome = home && !new URLSearchParams(location.search).has("groups");
    (initial ? Promise.resolve(initial) : api<Bootstrap>("bootstrap", { group, lastGroup, home })).then(data => {
      if (stale) return;
      useSeed.current = false;
      try {
        if (data.account.signedIn && !localStorage.getItem("taino-locale")) applyLocale.current(data.account.locale);
      } catch {}
      setInitialGroup(data.group);
      setGroups(data.groups);
      setAccount(data.account);
      setAccountError("");
      if (enterHome && data.group && location.pathname === "/" && !new URLSearchParams(location.search).has("groups")) {
        router.replace("/groups/" + data.group.id);
      } else if (home) setHomeResolved(true);
    }).catch(error => { if (!stale) setAccountError(errorCode(error)); });
    return () => { stale = true; };
  }, [group, home, path, retry, router, seed]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshAccount();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const timer = window.setInterval(refreshWhenVisible, 5 * 60 * 1000);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(timer);
    };
  }, [refreshAccount]);

  useEffect(() => {
    const failed = new URLSearchParams(window.location.search).has("authError");
    setAuthError(failed);
    if (failed && path === "/") setLoginOpen(true);
  }, [path]);
  useEffect(() => {
    if (account?.signedIn && new URLSearchParams(location.search).has("account")) setAccountOpen(true);
  }, [account?.signedIn]);
  useEffect(() => {
    if (!telegram) return;
    const back = () => {
      if (scannerOpen) setScannerOpen(false);
      else if (accountOpen) setAccountOpen(false);
      else if (loginOpen) setLoginOpen(false);
      else router.push(homeUrl);
    };
    if (!home || accountOpen || loginOpen || scannerOpen) telegram.BackButton.show();
    else telegram.BackButton.hide();
    telegram.BackButton.onClick(back);
    return () => telegram.BackButton.offClick(back);
  }, [telegram, home, accountOpen, loginOpen, scannerOpen, router]);
  useEffect(() => {
    if (!group || !account?.signedIn) return;
    try { localStorage.setItem("taino-last-group", group); } catch {}
  }, [group, account?.signedIn]);

  const joinCode = useCallback((invite: string) => {
    setScannerOpen(false); setHomeError(""); router.push("/invite/" + invite);
  }, [router]);
  const signedIn = Boolean(account?.signedIn);
  const go = (destination: string) => router.push(destination);
  const login = <Login next={path} configured={account?.configured} failed={authError}/>;
  const openAccount = () => signedIn ? setAccountOpen(true) : setLoginOpen(true);

  useEffect(() => {
    if (!group) return;
    try {
      if (sessionStorage.getItem("taino-created-exchange") === group) {
        sessionStorage.removeItem("taino-created-exchange");
        announce(createdMessage);
      }
    } catch {}
  }, [announce, createdMessage, group]);

  function chooseLanguage(value: Locale) {
    updateLocale(value);
    if (signedIn) api("locale", { locale: value }).catch(error => setAccountError(errorCode(error)));
  }

  return <>
    <FestiveBackground home={home}/>
    <a className="skip-link" href="#main-content">{t("skipToContent")}</a>
    <header className="topbar"><div className="topbar-inner">
      <Brand href={homeUrl}/>
      <SiteNavigation home={home} inExchange={Boolean(group)} signedIn={signedIn} openAccount={openAccount}/>
      <div className="top-controls">
        <LanguagePicker change={chooseLanguage}/>
        <IconButton className="top-icon" onClick={toggleSound} label={t("sound")} aria-pressed={sound}>
          {sound ? <Volume2 size={19}/> : <VolumeX size={19}/>}
        </IconButton>
        <Button className="account-button" variant="quiet" onClick={openAccount}>
          <UserRound size={18}/><span>{t(signedIn ? "account" : "login")}</span>
        </Button>
      </div>
    </div></header>
    <main id="main-content" tabIndex={-1} className={"page" + (home ? " home-page" : "")}>
      {accountError && <Notice error={accountError}><Button variant="quiet" onClick={() => setRetry(value => value + 1)}>{t("retry")}</Button></Notice>}
      {home ? !homeResolved && !accountError ? <Skeleton kind="home"/> : <>
        <section className="home-hero" aria-labelledby="home-title">
          <Scene kind="santa">
            <div className="hero-copy" aria-hidden="true"><Snowflake size={30}/><strong>{appName[0]}<br/>{appName.slice(1).join(" ")}</strong></div>
          </Scene>
          <section className="home-actions">
            <h1 id="home-title">{t("exchange")}</h1><p className="muted">{t("subtitle")}</p>
            <Button className="create-main" onClick={() => go("/create")}><Gift size={22}/>{t("create")}</Button>
            <div className="invite-split"><span/><strong>{t("inviteTitle")}</strong><span/></div>
            <form className="join-form" onSubmit={event => {
              event.preventDefault();
              const result = parseInvite(code);
              if (result) joinCode(result); else setHomeError("invalid_invite");
            }}>
              <label htmlFor="join-code">{t("inviteLabel")}</label>
              <div className="input-icon"><Link2 size={19}/><input id="join-code" value={code} onChange={event => { setCode(event.target.value); setHomeError(""); }} maxLength={400}
                placeholder={t("invitePlaceholder")} autoComplete="off" enterKeyHint="go" aria-invalid={!!homeError} aria-describedby={homeError ? "invite-error" : undefined} required/></div>
              {homeError && <div id="invite-error"><Notice error={homeError}/></div>}
              <Button variant="secondary" type="submit"><LogIn size={18}/>{t("enter")}</Button>
            </form>
            <Button className="scan-button" variant="quiet" onClick={() => setScannerOpen(true)}><QrCode size={19}/>{t("scan")}</Button>
          </section>
        </section>
        <section id="exchanges" className="card exchange-list stack" aria-labelledby="exchanges-title">
          <h2 id="exchanges-title">{t("myGroups")}</h2>
          {!signedIn ? <EmptyState icon={Gift} title={t("signInForExchanges")}>
              <Button variant="quiet" onClick={openAccount}>{t("login")}</Button>
            </EmptyState>
              : groups.length ? <ul className="exchange-rows">{groups.map(item => <li key={item.id}>
                <Link href={"/groups/" + item.id} className="exchange-row">
                  <span className={"exchange-thumb" + (item.archived ? " archived" : "")} aria-hidden="true">{item.archived && <CalendarDays size={24}/>}</span>
                  <span className="exchange-row-copy"><strong>{item.title}</strong>
                    <span className={"tag" + (item.archived ? "" : " success")}>{t(item.archived ? "archive" : "activeExchange")}</span>
                  </span>
                  <ChevronRight size={19} aria-hidden="true"/>
                </Link>
              </li>)}</ul> : <EmptyState icon={Gift} title={t("noExchanges")}/>}
        </section>
      </> : <>
        {(screen.kind === "create" || screen.kind === "invite") && <Link href={homeUrl} className="button quiet back-button">
          <ArrowLeft size={18}/>{t("home")}
        </Link>}
        {screen.kind === "create" ? <section className="create-view stack">
          <PageHeader title={t("create")} description={t("createHint")} art="gift"/>
          {signedIn ? <Create onCreated={id => {
            try { sessionStorage.setItem("taino-created-exchange", id); } catch {}
            go("/groups/" + id);
          }}/>
            : <div className="card narrow auth-card">{account ? login : !accountError && <Skeleton/>}</div>}
        </section> : invite ? <InviteScreen key={invite} code={invite} account={account} login={login}
          onJoined={id => router.replace("/groups/" + id)}/>
          : group ? signedIn ? <ExchangeScreen key={group} id={group} initialGroup={initialGroup?.id === group ? initialGroup : null}
            sound={sound} leave={() => go(homeUrl)}/>
          : account ? <section className="card narrow stack"><PageHeader title={t("group")}/>{login}</section>
            : !accountError && <Skeleton kind="group"/>
          : screen.kind === "mini" ? <Skeleton kind="home"/>
          : <section className="card narrow system-state stack"><div className="system-code" aria-hidden="true">404</div>
            <PageHeader title={t("pageNotFound")} description={t("pageNotFoundHint")}/>
            <Link href={homeUrl} className="button primary"><House size={19}/>{t("backHome")}</Link>
          </section>}
      </>}
    </main>
    <footer className="site-footer"><PrivacyLinks/></footer>
    {signedIn && account?.privacyAccepted === false && !accountOpen && <Modal title={t("privacyTitle")} close={() => setAccountOpen(true)}>
      <PrivacyConsent submit={async()=>{await api("privacy_accept",{version:PRIVACY_VERSION});await refreshAccount();}}/>
      <Button variant="quiet" onClick={()=>setAccountOpen(true)}>{t("privacyManage")}</Button>
    </Modal>}
    {scannerOpen && <Modal title={t("scan")} close={() => setScannerOpen(false)}><Scanner choose={joinCode}/></Modal>}
    {loginOpen && <Modal title={t("login")} close={() => setLoginOpen(false)}>{login}</Modal>}
    {accountOpen && account?.signedIn && <Modal title={t("account")} close={() => setAccountOpen(false)}>
      <AccountSettings account={account} update={refreshAccount}
        signedOut={() => {
          setGroups([]); setInitialGroup(null); setAccountOpen(false); setAccount(null);
          go(homeUrl); void refreshAccount();
        }}/>
    </Modal>}
  </>;
}

function SiteNavigation({ home, inExchange, signedIn, openAccount }: {
  home: boolean; inExchange: boolean; signedIn: boolean; openAccount: () => void
}) {
  const t = useWords();
  const [exchanges, setExchanges] = useState(false);
  useEffect(() => {
    if (!home) return;
    const sync = () => setExchanges(location.hash === "#exchanges");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [home]);

  return <nav className="site-nav" aria-label={t("navigation")}>
    <Link href={homeUrl} className="nav-link" aria-current={home && !exchanges ? "page" : undefined} onClick={() => setExchanges(false)}>
      <House size={18}/><span>{t("home")}</span>
    </Link>
    <Link href={homeUrl + "#exchanges"} className="nav-link" aria-current={inExchange || home && exchanges ? "location" : undefined} onClick={() => setExchanges(true)}>
      <ArrowLeftRight size={18}/><span>{t("exchanges")}</span>
    </Link>
    <Button className="mobile-account nav-link" variant="quiet" onClick={openAccount}>
      <UserRound size={19}/><span>{t(signedIn ? "profile" : "login")}</span>
    </Button>
  </nav>;
}

function Login({ next, configured, failed }: { next: string; configured?: boolean; failed?: boolean }) {
  const t = useWords();
  const [agreed,setAgreed] = useState(false),[busy,setBusy] = useState(false),[error,setError] = useState("");
  async function login(provider: string) {
    if (!agreed || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/privacy/consent",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({agreed:true,version:PRIVACY_VERSION})});
      if (!response.ok) throw Error("unavailable");
      location.assign("/auth/"+provider+"?next="+encodeURIComponent(next));
    } catch (error) {setError(errorCode(error));setBusy(false);}
  }
  return <div className="stack login-panel">
    <span className="emblem"><UserRound size={22} aria-hidden="true"/></span>
    <p className="muted">{t("loginHint")}</p>
    <Notice error={failed ? "auth_failed" : configured === false ? "setup" : undefined}/>
    {configured && <div className="stack auth-links">
      <PrivacyCheck checked={agreed} change={setAgreed}/><Notice error={error}/>
      <Button variant="secondary" disabled={!agreed || busy} onClick={()=>void login("google")}><b className="google-icon">G</b>{t("google")}</Button>
      <Button variant="secondary" disabled={!agreed || busy} onClick={()=>void login("telegram")}><Send size={20}/>{t("telegram")}</Button>
    </div>}
  </div>;
}

function Create({ onCreated }: { onCreated: (id: string) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locale = useLocale();
  return <div className="card create-card stack"><Notice error={error}/><ScheduleForm pending={busy} submit={data => {
    setBusy(true); setError("");
    api<{ id: string }>("create", data).then(async result => {
      await api("locale", { locale }).catch(() => {});
      onCreated(result.id);
    }).catch(error => setError(errorCode(error))).finally(() => setBusy(false));
  }}/></div>;
}

function InviteScreen({ code, account, login, onJoined }: {
  code: string; account: Account | null; login: React.ReactNode; onJoined: (id: string) => void
}) {
  const locale = useLocale(), t = useWords();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState("");
  const [profile, setProfile] = useState<{name: string; avatar: string}>(() => suggestedProfile(locale));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stale = false;
    if (account) api<Invite>("invite", { code }).then(result => {
      if (!stale) {
        if (result.status === "member" && result.id) onJoined(result.id);
        else setInvite(result);
      }
    }).catch(error => { if (!stale) setError(errorCode(error)); });
    return () => { stale = true; };
  }, [account?.signedIn, code]);

  return <section className="card narrow stack invite-view">
    <PageHeader title={invite?.title ?? t("enter")} eyebrow={t("oneInvite")} art="gift"/>
    <Notice error={error || (invite?.status === "full" ? "full" : invite?.status === "started" ? "already_started" : undefined)}/>
    {!invite && !error && <Skeleton/>}
    {invite && !account?.signedIn && login}
    {invite?.status === "open" && account?.signedIn && <form className="stack" onSubmit={event => {
      event.preventDefault(); setBusy(true); setError("");
      api<{ id: string }>("join", { code, ...profile }).then(async result => {
        await api("locale", { locale }).catch(() => {});
        onJoined(result.id);
      }).catch(error => setError(errorCode(error))).finally(() => setBusy(false));
    }}><ProfileFields profile={profile} change={setProfile}/><Button type="submit" pending={busy}><LogIn size={19}/>{t("join")}</Button></form>}
  </section>;
}
