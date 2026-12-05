
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ExternalLink, Gift, Heart, MessageCircle, PackageCheck, Send, Sparkles } from "lucide-react";
import type { Chat, Direction, Group } from "@/model";
import { api, Avatar, Button, EmptyState, errorCode, Notice, Skeleton, TextLinks, useLocale, useWords } from "@/components/ui";
import { Expand } from "@/components/forms";
import { dateLabel } from "@/components/words";
import { CapsulePanel } from "./extras";
import type { Mutate } from "./exchange-screen";

export function ChatPanel({ group, mutate, busy, sound }: { group: Group; mutate: Mutate; busy: boolean; sound?: () => void }) {
  const t = useWords();
  const [direction, setDirection] = useState<Direction>(() => location.hash === "#get" ? "get" : "give");
  useEffect(() => {
    const sync = () => {
      if (location.hash === "#get" || location.hash === "#give") setDirection(location.hash === "#get" ? "get" : "give");
    };
    window.addEventListener("hashchange",sync);
    return () => window.removeEventListener("hashchange",sync);
  }, []);
  const title = (side: Direction) => side === "give"
    ? group.give?.person.name || t("unavailablePeer") : group.get?.person.name || t("secret");
  return <section className="card chat-card stack">
    <div className="chat-tabs" aria-label={t("chat")}>
      {(["give","get"] as const).map(side => <Button key={side} variant="quiet" aria-pressed={side === direction} onClick={() => setDirection(side)}>
        {side === "give" ? <Gift size={22}/> : <Heart size={22}/>}
        <span><strong>{t(side)}</strong><small>{title(side)}</small></span>
        {!!group[side]?.unread && <b className="unread">{group[side]?.unread}</b>}
      </Button>)}
    </div>
    <Conversation key={direction} group={group} direction={direction} mutate={mutate} busy={busy} sound={sound}/>
  </section>;
}

function Conversation({ group, direction, mutate, busy, sound }: { group: Group; direction: Direction; mutate: Mutate; busy: boolean; sound?: () => void }) {
  const t = useWords(), locale = useLocale();
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [wishOpen, setWishOpen] = useState(false);
  const lastSeen = useRef(-1);
  const nonce = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const id = group.id;
  const archived = group.phase === "archive";
  const refresh = useCallback(async () => {
    const ticket = ++sequence.current;
    try {
      const data = await api<Chat>("chat", {group:id,direction});
      if (sequence.current === ticket) { setChat(data); setError(""); }
    } catch (error) {
      if (sequence.current === ticket) {
        const code = errorCode(error);
        if (["sealed","not_found","auth","account_deleting"].includes(code)) setChat(null);
        setError(code);
      }
    }
  }, [id,direction]);

  useEffect(() => {
    const check = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(check, 2600);
    document.addEventListener("visibilitychange",check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange",check); sequence.current++; };
  }, [refresh]);
  useEffect(() => { void refresh(); }, [group[direction]?.purchased, group[direction]?.received, group[direction]?.consent,
    group[direction]?.person.name, group[direction]?.wishesChanged, refresh]);

  const latest = chat?.messages?.at(-1)?.id ?? 0;
  const unread = chat?.unread ?? 0;
  useEffect(() => {
    if (latest && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [latest]);
  useEffect(() => {
    if (unread && latest > lastSeen.current && !document.hidden) {
      lastSeen.current = latest;
      api("see",{group:id,direction,message:latest,wishes:false}).catch(() => { lastSeen.current = -1; });
    }
  }, [latest,unread,id,direction]);
  useEffect(() => {
    if (wishOpen && chat?.wishesChanged && direction === "give") void api("see", {group:id,direction,message:latest,wishes:true}).catch(() => {});
  }, [wishOpen,chat?.wishesChanged,id,latest,direction]);

  if (!chat) return error ? <Notice error={error}><Button variant="quiet" onClick={() => void refresh()}>{t("retry")}</Button></Notice> : <Skeleton kind="chat"/>;
  const person = chat.person;
  const peerName = !person.available ? t("unavailablePeer") : person.name || t("secret");
  const done = direction === "give" ? chat.purchased : chat.received;

  return <div className="stack">
    <Notice error={error}/>
    <div className={"chat-peer" + (direction === "give" && person.available && !archived ? " reveal-peer" : "")}>
      <Avatar person={person} large/><div><small>{t(direction === "give" && person.available ? "yourRecipient" : "chat")}</small><h2>{peerName}</h2></div>
    </div>
    {direction === "give" && person.available && <details className="expand" open={wishOpen} onToggle={event => setWishOpen(event.currentTarget.open)}>
      <summary><span>{t("wishlist")}{(chat.wishesChanged || group.give?.wishesChanged) && <span className="tag">{t("wishChanged")}</span>}</span>
        <ChevronDown className="disclosure-arrow" size={17} aria-hidden="true"/></summary>
      <div className="expand-content stack">
        {chat.wishes?.items.map((item,index) => <div className="subcard wish-item" key={index}><Gift className="wish-gift" size={17}/> <strong>{item.title}</strong>
          {item.note && <p>{item.note}</p>}
          {item.link && <a className="wish-link" href={item.link} target="_blank" rel="noreferrer">{t("link")}<ExternalLink size={14} aria-hidden="true"/></a>}
        </div>)}
        {chat.wishes?.sizes && <p><strong>{t("sizes")}</strong> · {chat.wishes.sizes}</p>}
        {chat.wishes?.avoid && <p><strong>{t("avoid")}</strong> · {chat.wishes.avoid}</p>}
        {!chat.wishes?.items.length && !chat.wishes?.sizes && !chat.wishes?.avoid && <EmptyState icon={Gift} title={t("noWishes")}/>}
      </div>
    </details>}
    <div className="messages" ref={scroller} role="log" aria-label={t("chat")}>
      {!chat.messages?.length && <div className="empty-chat"><MessageCircle size={30}/><p>{t("emptyChat")}</p></div>}
      {chat.messages?.map(message => <div key={message.id} className={"message" + (message.mine ? " mine" : "")}>
        <div className="message-meta"><strong>{message.mine ? t("you") : peerName}</strong>
          <time dateTime={message.sentAt}>{dateLabel(message.sentAt,locale,group.zone)}</time></div>
        <p><TextLinks value={message.body}/></p>
      </div>)}
    </div>
    {!archived && person.available && <>
      {!chat.messages?.length && <div className="suggestions">{(["promptSizes","promptWishes","promptHandoff"] as const).map(prompt =>
        <button type="button" key={prompt} onClick={() => { setDraft(t(prompt)); nonce.current = null; }}><Sparkles size={13}/>{t(prompt)}</button>
      )}</div>}
      <form className="composer" onSubmit={async event => {
        event.preventDefault();
        if (!draft.trim() || busy) return;
        nonce.current ??= crypto.randomUUID();
        if (await mutate("message",{direction,body:draft,nonce:nonce.current})) {
          setDraft(""); nonce.current = null; await refresh();
        }
      }}><textarea rows={2} required maxLength={2000} value={draft} onChange={event => { setDraft(event.target.value); nonce.current = null; }}
        aria-label={t("message")} placeholder={t("messagePlaceholder")}/>
        <Button className="icon" type="submit" disabled={busy || !draft.trim()} aria-label={t("send")}><Send size={21}/></Button>
      </form>
    </>}
    {done ? <Notice><Check size={18}/>{t(direction === "give" ? "bought" : "received")}</Notice>
      : !archived && <Button variant="secondary" disabled={busy} onClick={async () => {
        if (await mutate(direction === "give" ? "purchased" : "received")) await refresh();
      }}><PackageCheck size={20}/>{t(direction === "give" ? "markBought" : "markReceived")}</Button>}
    {group.phase === "handoff" && person.available && <Button variant="quiet" disabled={busy}
      onClick={async () => { if (await mutate("consent",{direction,agree:!chat.consent})) await refresh(); }}>
      {t(chat.consent ? "undoReveal" : direction === "give" ? "revealGive" : "revealGet")}
    </Button>}
    {(group[direction]?.capsule || direction === "give" && !archived && person.available) && <Expand label={t("capsule")}>
      <CapsulePanel group={group} direction={direction} mutate={mutate} busy={busy} sound={sound}/>
    </Expand>}
  </div>;
}
