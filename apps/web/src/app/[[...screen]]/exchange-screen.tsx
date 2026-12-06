
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive, CalendarDays, Check, Circle, Clock3, Copy, Gift, Hourglass, ListChecks, Mail, Pencil, QrCode, Send, Settings2, TreePine, UserRound, Users, Wallet, X
} from "lucide-react";
import type { Group } from "@/model";
import { api, Avatar, Button, errorCode, IconButton, Loading, Modal, Notice, PageHeader, Progress, Scene, Skeleton, useConfirmation, useLocale, useToast, useWords } from "@/components/ui";
import { useTelegram } from "@/components/telegram-provider";
import { miniAppInvite } from "@/telegram/links";
import { Expand, ProfileFields, ScheduleForm, WishlistEditor } from "@/components/forms";
import { SelectField } from "@/components/pickers";
import { money, WishlistItems } from "@/components/wish-budget";
import { dateLabel } from "@/components/words";
import { ChatPanel } from "./chat";
import { CapsulePanel, TreePanel } from "./extras";

export type Mutate = (action: string, payload?: object) => Promise<boolean>;

function chime() {
  try {
    const audio = new AudioContext();
    void audio.resume().catch(() => {});
    [523, 659, 784].forEach((frequency, i) => {
      const note = audio.createOscillator();
      const gain = audio.createGain();
      const time = audio.currentTime + i * .095;
      note.frequency.value = frequency;
      gain.gain.setValueAtTime(.09, time);
      gain.gain.exponentialRampToValueAtTime(.001, time + .29);
      note.connect(gain).connect(audio.destination);
      note.start(time); note.stop(time + .30);
      if (i === 2) note.onended = () => { void audio.close(); };
    });
  } catch {}
}

export function ExchangeScreen({ id, initialGroup = null, sound, leave }: {
  id: string; initialGroup?: Group | null; sound: boolean; leave: () => void
}) {
  const t = useWords();
  const [group, setGroup] = useState(initialGroup);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState(() => typeof window !== "undefined" && ["#capsule", "#tree"].includes(location.hash) ? location.hash.slice(1) : "main");
  const [dialog, setDialog] = useState<"wishlist" | "profile" | null>(() => typeof window !== "undefined" && location.hash === "#wishlist" ? "wishlist" : null);
  const [archiveCount, setArchiveCount] = useState<number | null>(null);
  const [crack, setCrack] = useState(false);
  const [opening, setOpening] = useState(false);
  const [seconds, setSeconds] = useState(5);
  const request = useRef(0);
  const write = useRef(false);
  const clock = useRef({ server: Date.parse(initialGroup?.now ?? "") || 0, local: performance.now() });
  const hasInitialGroup = useRef(Boolean(initialGroup));

  const refresh = useCallback(async () => {
    const current = ++request.current;
    try {
      const data = await api<Group>("state", { group: id });
      if (current !== request.current) return;
      clock.current = { server: Date.parse(data.now), local: performance.now() };
      setGroup(data); setLoadError("");
    } catch (error) {
      if (current === request.current) {
        const code = errorCode(error);
        if (["not_found","account_deleting","auth","forbidden"].includes(code)) setGroup(null);
        setLoadError(code);
      }
    }
  }, [id]);

  useEffect(() => {
    if (hasInitialGroup.current) hasInitialGroup.current = false;
    else void refresh();
    const check = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(check, 2500);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);

  useEffect(() => {
    const sync = () => {
      setSection(["#capsule", "#tree"].includes(location.hash) ? location.hash.slice(1) : "main");
      if (location.hash === "#wishlist") setDialog("wishlist");
    };
    window.addEventListener("hashchange",sync);
    return () => window.removeEventListener("hashchange",sync);
  }, []);

  useEffect(() => {
    const deadline = group?.countdownUntil;
    if (group?.phase !== "countdown" || !deadline) return;
    const tick = () => {
      const now = clock.current.server + performance.now() - clock.current.local;
      setSeconds(Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000)));
      if (now >= Date.parse(deadline)) { clearInterval(timer); void refresh(); }
    };
    const timer = setInterval(tick, 100);
    tick();
    return () => clearInterval(timer);
  }, [group?.countdownUntil, group?.phase, refresh]);

  async function mutate(action: string, payload: object = {}) {
    if (write.current) return false;
    write.current = true;
    setBusy(true); setError("");
    try {
      const result = await api<{missing?: number}>(action, { group: id, ...payload });
      if (action === "archive") setArchiveCount(result.missing ?? null);
      if (action === "leave") leave(); else await refresh();
      return true;
    } catch (error) { setError(errorCode(error)); return false; }
    finally { setBusy(false); write.current = false; }
  }

  if (!group) return loadError ? <section className="card narrow stack">
    <PageHeader title={t("group")}/><Notice error={loadError}/>
    <Button variant="secondary" onClick={() => void refresh()}>{t("retry")}</Button>
  </section> : <Skeleton kind="group"/>;

  const archived = group.phase === "archive";
  const personal = group.phase !== "lobby" && group.phase !== "countdown";
  const showEnvelope = group.phase === "countdown" || (personal && (!group.self.opened || opening));
  const showTree = section === "tree" && (group.tree || group.organizer && !archived);
  const capsuleShortcut = group.get?.capsule && section === "capsule";

  async function openEnvelope() {
    if (opening) return;
    setOpening(true); setCrack(true);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (sound) chime();
    await Promise.all([mutate("open"), new Promise(resolve => setTimeout(resolve, reduced ? 0 : 480))]);
    setCrack(false); setOpening(false);
  }

  return <div className="group-page">
    <nav className="group-nav" aria-label={t("group")}>
      <Button variant="quiet" aria-current={!showTree && !capsuleShortcut ? "page" : undefined} onClick={() => setSection("main")}><Users size={18}/>{t("group")}</Button>
      {(group.tree || group.organizer && !archived) && <Button variant="quiet" aria-current={showTree ? "page" : undefined} onClick={() => setSection("tree")}>
        <TreePine size={18}/>{t("tree")}</Button>}
      {group.get?.capsule && <Button variant="quiet" aria-current={capsuleShortcut ? "page" : undefined} onClick={() => setSection("capsule")}>
        <Hourglass size={18}/>{t("capsule")}</Button>}
    </nav>
    {loadError && <Notice error={loadError}/>}
    {error && <Notice error={error}>{error === "draw_impossible" && <Button variant="quiet" onClick={() => {
      const disclosure = document.querySelector<HTMLDetailsElement>("#exclusions");
      if (disclosure) { disclosure.open = true; disclosure.scrollIntoView({block: "start"}); disclosure.querySelector("summary")?.focus(); }
    }}>{t("checkExclusions")}</Button>}</Notice>}
    {archived && <Notice>{t("archivedNote")}</Notice>}
    {showTree ? <TreePanel group={group} mutate={mutate} busy={busy} sound={sound ? chime : undefined}/>
      : capsuleShortcut ? <section className="card narrow"><CapsulePanel group={group} direction="get" mutate={mutate} busy={busy} sound={sound ? chime : undefined}/></section>
        : showEnvelope ? <section className={"card envelope-card" + (crack ? " cracking" : "")}>
          <Scene kind="envelope"><div className="envelope-title">
            <h1>{t(group.phase === "countdown" ? "starting" : "envelope")}</h1>
            {group.phase === "countdown" ? <strong key={seconds} className="countdown" role="timer">{seconds}</strong> : <p>{t("drawDone")}</p>}
          </div></Scene>
          {group.phase !== "countdown" && <Button disabled={busy} pending={opening} className="envelope-action" onClick={() => void openEnvelope()}>
            <Mail size={22}/>{t("openEnvelope")}
          </Button>}
        </section> : group.phase === "lobby" ? <Lobby group={group} mutate={mutate} busy={busy} openWishes={() => setDialog("wishlist")} openProfile={() => setDialog("profile")}/>
          : <div className="active-view stack"><PageHeader title={group.title} eyebrow={archived ? t("archive") : t("drawDone")}/>
            <div className="active-layout">
              <ChatPanel group={group} mutate={mutate} busy={busy} sound={sound ? chime : undefined}/>
              <aside className="stack">
                <section className="card stack"><GroupFacts group={group}/>
                  {group.details && <p className="subcard preserve">{group.details}</p>}
                  <OwnWishlist group={group}/>
                  {!archived && <div className="stack">
                    <Button variant="secondary" onClick={() => setDialog("wishlist")}><ListChecks size={18}/>{t("editWishes")}</Button>
                    <Button variant="quiet" onClick={() => setDialog("profile")}><UserRound size={18}/>{t("editProfile")}</Button>
                  </div>}
                </section>
                {group.progress && <section className="card stack"><h2>{t("progress")}</h2>
                  <Progress label={t("boughtCount",{n:group.progress.purchased,total:group.progress.total})} value={group.progress.purchased} total={group.progress.total}/>
                  <Progress label={t("receivedCount",{n:group.progress.received,total:group.progress.total})} value={group.progress.received} total={group.progress.total}/>
                  {!archived && <DetailsEditor group={group} mutate={mutate} busy={busy}/>}
                  {group.phase === "handoff" && <Button variant="secondary" disabled={busy} onClick={() => void mutate("archive")}><Archive size={17}/>{t("archiveAction")}</Button>}
                </section>}
                <WishReview group={group}/>
              </aside>
            </div>
          </div>}
    {dialog === "wishlist" && <Modal title={t("wishlist")} close={() => setDialog(null)}>
      <WishlistEditor key={group.currency} group={group} busy={busy} save={async wishes => {
        if (await mutate("wishes", { wishes, currency: group.currency })) setDialog(null);
      }}/><Notice error={error}/>
    </Modal>}
    {dialog === "profile" && <Modal title={t("editProfile")} close={() => setDialog(null)}>
      <ProfileEditor group={group} busy={busy} save={async profile => {
        if (await mutate("profile", profile)) setDialog(null);
      }}/><Notice error={error}/>
    </Modal>}
    {archiveCount !== null && <Modal title={t("archiveAction")} close={() => setArchiveCount(null)}>
      <div className="stack"><p>{t("archiveConfirm",{n:archiveCount})}</p>
        <div className="dialog-actions"><Button variant="secondary" data-dialog-focus onClick={() => setArchiveCount(null)}>{t("cancel")}</Button>
          <Button pending={busy} onClick={() => void mutate("archive",{confirmedMissing:archiveCount})}>{t("archiveAction")}</Button></div>
      </div>
    </Modal>}
  </div>;
}

function GroupFacts({ group }: { group: Group }) {
  const t = useWords(), locale = useLocale();
  const budget = money(group.budget, group.currency, locale);
  return <dl className="facts">
    <div><dt><Wallet size={18}/>{t("budget")}</dt><dd>{budget}</dd></div>
    <div><dt><CalendarDays size={18}/>{t("drawDate")}</dt><dd>{dateLabel(group.drawAt,locale,group.zone)}</dd></div>
    <div><dt><Clock3 size={18}/>{t("handoffDate")}</dt><dd>{dateLabel(group.handoffAt,locale,group.zone)}</dd></div>
  </dl>;
}

function OwnWishlist({ group }: { group: Group }) {
  const t = useWords();
  const { items } = group.self.wishes;
  if (!items.length) return null;
  return <Expand label={<>{t("ownWishes")}{(["over_budget", "unconfirmed", "within_budget"] as const).map(status => {
    const count = items.filter(item => (item.status ?? "unconfirmed") === status).length;
    return count > 0 && <span className={`tag wish-status ${status}`} key={status}>{t(status)} · {count}</span>;
  })}</>}>
    <div className="stack"><WishlistItems items={items} group={group}/></div>
  </Expand>;
}

function WishReview({ group }: { group: Group }) {
  const t = useWords();
  if (!group.organizer || !group.wishReview?.length) return null;
  return <section className="card stack"><Expand label={t("wishReview")}>
    <div className="stack">{group.wishReview.map(review => <section className="stack" key={review.member}>
      <h3>{group.people.find(person => person.id === review.member)?.name}</h3>
      <WishlistItems items={review.items} group={group}/>
    </section>)}</div>
  </Expand></section>;
}

function Lobby({ group, mutate, busy, openWishes, openProfile }: {
  group: Group; mutate: Mutate; busy: boolean; openWishes: () => void; openProfile: () => void
}) {
  const t = useWords(), locale = useLocale();
  const confirmation = useConfirmation();
  const ready = group.people.filter(person => person.ready).length;
  const early = Date.parse(group.drawAt) > Date.parse(group.now);
  const filled = ready === group.capacity && group.people.length === group.capacity;
  return <div className="lobby-view stack">
    <PageHeader title={group.title} eyebrow={t("lobby")} art="santa"/>
    <div className="lobby-layout">
      <section className="card lobby-card stack">
        {group.organizer && group.code && <InviteCard code={group.code}/>}
        <div className="section-head"><h2>{t("participants")}</h2><span className="tag">{group.people.length}/{group.capacity}</span></div>
        <Progress label={t("readyCount",{n:ready,total:group.capacity})} value={ready} total={group.capacity}/>
        <ul className="people">{group.people.map(person =>
          <li key={person.id} className={person.id === group.self.id ? "is-self" : undefined}><Avatar person={person}/><div><strong>{person.name}</strong>
            <small>{person.id === group.self.id ? t("you") : person.organizer ? t("organizer") : null}</small></div>
            <span className={"ready-icon" + (person.ready ? " done" : "")} title={t(person.ready ? "isReady" : "notReady")}>
              <span className="sr-only">{t(person.ready ? "isReady" : "notReady")}</span>{person.ready ? <Check size={20}/> : <Circle size={19}/>}
            </span>
            {group.organizer && person.id !== group.self.id && <IconButton className="remove-person" label={t("remove") + " " + person.name}
              disabled={busy} onClick={() => confirmation.confirm({
                title: t("remove") + " " + person.name, message: t("removeMember"), danger: true,
                action: () => void mutate("remove", { member: person.id })
              })}><X size={16}/></IconButton>}
          </li>
        )}</ul>
        {group.organizer && <small className="muted">{t("joined",{n:group.people.length,total:group.capacity})}</small>}
        {group.organizer && group.self.ready ? <>
          <div className="lobby-action"><Button disabled={early || !filled} pending={busy} onClick={() => void mutate("draw")}><Gift size={21}/>{t("draw")}</Button></div>
          {early || !filled ? <Notice>{early ? t("drawDate") + " · " + dateLabel(group.drawAt, locale, group.zone) : t("readyCount",{n:ready,total:group.capacity})}</Notice> : null}
          <Button variant="quiet" disabled={busy} onClick={() => void mutate("ready",{ready:false})}>{t("unready")}</Button>
        </> : <div className="lobby-action"><Button variant={group.self.ready ? "secondary" : "primary"} pending={busy}
          onClick={() => void mutate("ready",{ready:!group.self.ready})}><Check size={21}/>{t(group.self.ready ? "unready" : "ready")}</Button></div>}
      </section>
      <aside className="stack">
        <section className="card stack">
          <GroupFacts group={group}/>
          {group.details && <p className="subcard preserve">{group.details}</p>}
          <OwnWishlist group={group}/>
          <div className="group-profile-actions">
            <Button variant="secondary" onClick={openWishes}><ListChecks size={18}/>{t("editWishes")}</Button>
            <Button variant="secondary" onClick={openProfile}><UserRound size={18}/>{t("editProfile")}</Button>
          </div>
          {!group.organizer && <Button variant="quiet" disabled={busy} onClick={() => confirmation.confirm({
            title: t("leave"), message: t("leaveConfirm"), danger: true, action: () => void mutate("leave")
          })}>{t("leave")}</Button>}
        </section>
        {group.organizer && <section className="card stack">
          <h2><Settings2 size={20}/>{t("settings")}</h2>
          <Expand label={t("exchangeSetup")}><ScheduleForm group={group} pending={busy} submit={input => void mutate("schedule", input)}/></Expand>
          <Exclusions group={group} mutate={mutate} busy={busy}/>
          <DetailsEditor group={group} mutate={mutate} busy={busy}/>
        </section>}
        <WishReview group={group}/>
      </aside>
    </div>
    {confirmation.dialog}
  </div>;
}

function DetailsEditor({group, mutate, busy}: {group:Group;mutate:Mutate;busy:boolean}) {
  const t = useWords();
  return <Expand label={t("handoffDetails")}><form className="stack" onSubmit={event => {
    event.preventDefault(); void mutate("details",{details:String(new FormData(event.currentTarget).get("details"))});
  }}><label className="sr-only" htmlFor="details">{t("handoffDetails")}</label>
    <textarea id="details" name="details" rows={3} maxLength={1000} defaultValue={group.details}/>
    <Button variant="secondary" disabled={busy} type="submit">{t("save")}</Button></form></Expand>;
}

function ProfileEditor({group, busy, save}: {group:Group;busy:boolean;save:(profile:{name:string;avatar:string})=>void}) {
  const t = useWords();
  const [profile,setProfile] = useState({name:group.self.name ?? "",avatar:group.self.avatar ?? "surprise-gift"});
  return <form className="stack" onSubmit={event => {event.preventDefault(); save(profile);}}>
    <ProfileFields profile={profile} change={setProfile}/><Button type="submit" pending={busy}>{t("save")}</Button>
  </form>;
}

function Exclusions({ group, mutate, busy }: { group: Group; mutate: Mutate; busy: boolean }) {
  const t = useWords();
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [replaces, setReplaces] = useState<{ first: string; second: string }>();
  const participants = group.people.map(person => ({ value: person.id, label: person.name ?? t("unavailablePeer") }));
  const otherParticipants = participants.filter(person => person.value !== first);
  const alreadyExcluded = group.exclusions?.some(([a, b]) => (a === first && b === second) || (a === second && b === first));
  const havePair = participants.some(person => person.value === first) && otherParticipants.some(person => person.value === second);
  function reset() { setFirst(""); setSecond(""); setReplaces(undefined); }
  return <Expand id="exclusions" label={t("exclusions")}><div className="stack">
    <p className="muted">{t("exclusionsHint")}</p>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      if (!busy && havePair && !alreadyExcluded && await mutate("exclusion", { first, second, enabled: true, replaces })) reset();
    }}>
      <SelectField label={t("firstPerson")} value={first} options={participants} change={next => {
        setFirst(next);
        if (next === second) setSecond("");
      }}/>
      <SelectField label={t("secondPerson")} value={second} options={otherParticipants} change={setSecond}/>
      <Button type="submit" variant="secondary" disabled={busy || !havePair || alreadyExcluded}>{t(replaces ? "save" : "addPair")}</Button>
      {replaces && <Button variant="quiet" disabled={busy} onClick={reset}>{t("cancel")}</Button>}
    </form>
    {group.exclusions?.map(([a,b]) => <div className="subcard line" key={a+b}>
      <span>{group.people.find(person => person.id === a)?.name} · {group.people.find(person => person.id === b)?.name}</span>
      <div className="line">
        <IconButton label={t("editPair")} disabled={busy} onClick={() => { setFirst(a); setSecond(b); setReplaces({ first: a, second: b }); }}><Pencil size={16}/></IconButton>
        <IconButton label={t("remove")} disabled={busy} onClick={async () => {
          if (await mutate("exclusion", { first: a, second: b, enabled: false }) && replaces?.first === a && replaces.second === b) reset();
        }}><X size={17}/></IconButton>
      </div>
    </div>)}
  </div></Expand>;
}

function InviteCard({ code }: { code: string }) {
  const t = useWords();
  const announce = useToast();
  const { app: telegram, bot } = useTelegram();
  const [show,setShow] = useState(false);
  const [qr,setQr] = useState("");
  const [qrError,setQrError] = useState(false);
  const [url, setUrl] = useState("");
  const link = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUrl(telegram && bot ? miniAppInvite(bot, code) : new URL("/invite/" + code, location.origin).href);
    setQr("");
    setQrError(false);
  }, [code, telegram, bot]);

  useEffect(() => {
    if (!show || !url || qr) return;
    let stale = false;
    import("qrcode").then(module => module.toDataURL(url, { margin: 2, width: 330 }))
      .then(result => { if (!stale) setQr(result); })
      .catch(() => { if (!stale) setQrError(true); });
    return () => { stale = true; };
  }, [show, qr, url]);

  return <section className="invite-card" aria-label={t("inviteFriends")}>
    <div className="invite-code"><small>{t("code")}</small><strong>{code.slice(0,3)} {code.slice(3)}</strong></div>
    <div className="invite-controls">
      <IconButton label={t("copy")} disabled={!url} onClick={async () => {
        try { await navigator.clipboard.writeText(url); announce(t("copied")); }
        catch { link.current?.focus(); link.current?.select(); }
      }}><Copy size={22}/></IconButton>
      <IconButton label={t("qr")} disabled={!url} onClick={() => { setQrError(false); setShow(true); }}><QrCode size={23}/></IconButton>
    </div>
    <label className="invite-link">{t("inviteLink")}
      <input ref={link} readOnly value={url} onFocus={event => event.target.select()}/>
    </label>
    {url && <a className="button quiet invite-share" href={"https://t.me/share/url?url=" + encodeURIComponent(bot ? miniAppInvite(bot, code) : url)}
      target="_blank" rel="noreferrer" onClick={event => {
        if (telegram) { event.preventDefault(); telegram.openTelegramLink(event.currentTarget.href); }
      }}><Send size={17}/>{t("shareTelegram")}</a>}
    {show && <Modal title={t("code") + " " + code} close={() => setShow(false)}>
      {qr && <img className="qr" src={qr} width="330" height="330" alt={t("qr")}/>}
      {qrError ? <Notice error="unavailable"/> : !qr && <Loading/>}
      <input readOnly value={url} aria-label={t("inviteLabel")} onFocus={event => event.target.select()}/>
    </Modal>}
  </section>;
}
