"use client";

import { useEffect, useState } from "react";
import { Check, LogOut, Send, ShieldCheck, Trash2 } from "lucide-react";
import type { Account } from "@/model";
import { api, AvatarImage, Button, errorCode, Notice, useConfirmation, useLocale, useWords } from "@/components/ui";
import { useTelegram } from "@/components/telegram-provider";

export function AccountSettings({ account, update, signedOut }: {
  account: Account; update: () => Promise<void>; signedOut: () => void
}) {
  const t = useWords(), locale = useLocale();
  const { app: telegram } = useTelegram();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmation = useConfirmation();

  async function work(run: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await run(); }
    catch (error) { setError(errorCode(error)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!url || account.linked) return;
    const timer = window.setInterval(() => void update(), 3500);
    return () => window.clearInterval(timer);
  }, [url, account.linked, update]);

  async function logout() {
    const result = await fetch("/auth/logout", { method: "POST" });
    if (!result.ok) throw Error("unavailable");
    signedOut();
  }

  return <div className="account-settings">
    <div className="account-identity">
      <AvatarImage avatar="star-keeper" className="account-avatar"/>
      <div><p>{t("accountWelcome")}</p><h3>{account.displayName || t("accountFallback")}</h3></div>
    </div>
    <p className="account-session"><ShieldCheck size={18}/>{t("sessionSaved")}</p>
    <Notice error={error}/>
    <section className={"telegram-card" + (account.linked ? " connected" : "")}>
      <div className="telegram-card-heading"><span className="telegram-mark"><Send size={24}/></span>
        <div><h3>{t("accountTelegram")}</h3><p>{t("telegramBenefits")}</p></div>
      </div>
      {account.linked ? <>
        <p className="connection-status" role="status"><Check size={18}/>{t("linked")}</p>
        <Button variant="quiet" disabled={busy} onClick={() => void work(async () => {
          await api("telegram_unlink"); setUrl(""); await update();
        })}>{t("unlinkTelegram")}</Button>
      </> : url ? <div className="stack">
        <p>{t("telegramStep")}</p>
        <a className="button telegram-connect" href={url} target="_blank" rel="noreferrer"><Send size={18}/>{t("openBot")}</a>
        <p className="connection-wait" role="status">{t("connectionPending")}</p>
      </div> : <Button className="telegram-connect" disabled={busy} onClick={() => void work(async () => {
        if (telegram?.isVersionAtLeast("6.9")) {
          const allowed = await new Promise<boolean>(resolve => telegram.requestWriteAccess(resolve));
          if (!allowed) return;
          const response = await fetch("/api/telegram/session", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ initData: telegram.initData, notifications: true }) });
          const data = await response.json();
          if (!response.ok) throw Error(data.error || "unavailable");
          await update();
          return;
        }
        const reply = await api<{url: string}>("telegram_link", { locale });
        setUrl(reply.url);
      })}><Send size={18}/>{t("linkTelegram")}</Button>}
    </section>

    <div className="account-footer">
      <Button variant="secondary" disabled={busy} onClick={() => void work(logout)}><LogOut size={17}/>{t("logout")}</Button>
      <Button className="account-delete" variant="danger" disabled={busy} onClick={() => confirmation.confirm({
        title: t("deleteAccount"), message: t("confirmDelete"), danger: true,
        action: () => void work(async () => { await api("delete_account"); signedOut(); })
      })}><Trash2 size={16}/>{t("deleteAccount")}</Button>
    </div>
      <p className="music-credit">{t("backgroundMusic")} · Jingle Bells (Calm)<br/>
        <a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100188" target="_blank" rel="noreferrer">Kevin MacLeod (incompetech.com)</a>
        {" · "}<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>
      </p>
    {confirmation.dialog}
  </div>;
}
