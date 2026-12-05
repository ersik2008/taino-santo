
"use client";

import { createContext, useCallback, useContext, useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import Link from "next/link";
import { Check, LoaderCircle, X, type LucideIcon } from "lucide-react";
import { avatarSrc, type Locale, type Person } from "@/model";
import { errorText, translate } from "./words";

export const Language = createContext<Locale>("ru");
export function useLocale() { return useContext(Language); }
export function useWords() { return translate(useLocale()); }

export async function api<T = Record<string, never>>(action: string, data: object = {}) {
  const response = await fetch("/api/exchange", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action })
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error ?? "unavailable");
  return result as T;
}

export function errorCode(error: unknown) {
  return error instanceof Error ? error.message : "unavailable";
}

export function Notice({ error, children }: { error?: string; children?: ReactNode }) {
  const locale = useLocale();
  if (!error && !children) return null;
  return <div className={error ? "notice danger" : "notice"} role={error ? "alert" : "status"}>
    {error && errorText(locale, error)}{children}
  </div>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  pending?: boolean;
};

export function Button({ children, variant = "primary", pending = false, className, disabled, ...props }: ButtonProps) {
  return <button type="button" {...props} disabled={disabled || pending} aria-busy={pending || undefined}
    className={["button", variant, className].filter(Boolean).join(" ")}>
    {pending && <LoaderCircle className="spinner" size={17} aria-hidden="true"/>}{children}
  </button>;
}

export function IconButton({ label, variant = "quiet", className, ...props }: ButtonProps & {label: string}) {
  return <Button {...props} variant={variant} className={["icon", className].filter(Boolean).join(" ")} aria-label={label} title={label}/>;
}

export function Loading() {
  const t = useWords();
  return <div role="status" className="loading">
    <span><LoaderCircle className="spinner" size={18} aria-hidden="true"/>{t("loading")}</span>
  </div>;
}

export function Skeleton({ kind = "form" }: { kind?: "home" | "group" | "form" | "chat" }) {
  const t = useWords();
  return <div className={"skeleton skeleton-" + kind} role="status" aria-label={t("loading")}>
    <span className="sr-only">{t("loading")}</span>
    {kind === "group" || kind === "home" ? <div className="skeleton-layout" aria-hidden="true">
      <div className="skeleton-card"><div className="skeleton-block skeleton-scene"/>
        <div className="skeleton-block skeleton-title"/><div className="skeleton-block skeleton-line"/>
        <div className="skeleton-block skeleton-button"/></div>
      <div className="skeleton-card"><div className="skeleton-block skeleton-title"/>
        <div className="skeleton-block skeleton-field"/><div className="skeleton-block skeleton-field"/>
        <div className="skeleton-block skeleton-button"/></div>
    </div> : kind === "chat" ? <div className="skeleton-conversation" aria-hidden="true">
      <div className="skeleton-peer"><div className="skeleton-block skeleton-avatar"/><div className="skeleton-block skeleton-title"/></div>
      <div className="skeleton-block skeleton-bubble"/><div className="skeleton-block skeleton-bubble mine"/>
      <div className="skeleton-block skeleton-bubble"/><div className="skeleton-block skeleton-field"/>
    </div> : <div className="skeleton-fields" aria-hidden="true">
      <div className="skeleton-block skeleton-line"/><div className="skeleton-block skeleton-field"/>
      <div className="skeleton-block skeleton-line"/><div className="skeleton-block skeleton-field"/>
      <div className="skeleton-block skeleton-button"/>
    </div>}
  </div>;
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return <div className="empty-state">
    <span className="emblem"><Icon size={22} aria-hidden="true"/></span>
    <div className="empty-copy"><p>{title}</p>{children}</div>
  </div>;
}

const Announcements = createContext<(message: string) => void>(() => {});
export function useToast() { return useContext(Announcements); }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const announce = useCallback((message: string) => setToast(previous => ({ id: (previous?.id ?? 0) + 1, message })), []);
  return <Announcements.Provider value={announce}>{children}
    {toast && <Toast key={toast.id} message={toast.message}/>}
  </Announcements.Provider>;
}

function Toast({ message }: { message: string }) {
  const [visible, setVisible] = useState(true);
  const t = useWords();
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 4500);
    return () => clearTimeout(timer);
  }, []);
  return <div role="status" className={visible ? "toast" : "sr-only"}>
    {visible && <><span className="ready-icon done"><Check size={20} aria-hidden="true"/></span>
      <strong>{message}</strong><IconButton label={t("close")} onClick={() => setVisible(false)}><X size={17}/></IconButton></>}
  </div>;
}

export function Progress({ label, value, total }: { label: string; value: number; total: number }) {
  return <div className="progress"><strong>{label}</strong><progress aria-label={label} value={value} max={total}/></div>;
}

export function AvatarImage({ avatar, className = "" }: { avatar?: string | null; className?: string }) {
  return <span className={className} aria-hidden="true"><img src={avatarSrc(avatar)} alt=""/></span>;
}

export function Avatar({ person, large = false }: { person: Person; large?: boolean }) {
  return <AvatarImage avatar={person.available ? person.avatar : undefined} className={"avatar" + (large ? " large" : "")}/>;
}

export function Snow() {
  return <div className="snow" aria-hidden="true">{Array.from({length: 10}, (_, index) =>
    <i key={index} style={{left: (index * 31 % 101) + "%", animationDelay: -index * 1.43 + "s", animationDuration: 7 + index % 5 + "s"}}/>
  )}</div>;
}

export function Scene({ kind, className, children }: { kind: "santa" | "envelope" | "tree" | "gift"; className?: string; children?: ReactNode }) {
  return <div className={["scene", "scene-" + kind, className].filter(Boolean).join(" ")}><Snow/>{children}</div>;
}

export function PageHeader({ title, description, eyebrow, art }: { title: string; description?: string; eyebrow?: string; art?: "santa" | "gift" }) {
  const copy = <div className="page-heading">
    {eyebrow && <p className="eyebrow">{eyebrow}</p>}
    <h1>{title}</h1>{description && <p className="heading-description">{description}</p>}
  </div>;
  return <header className="page-header">{art ? <Scene kind={art} className="header-scene">{copy}</Scene> : copy}</header>;
}

export function FestiveBackground({ home }: {home: boolean}) {
  return <div className={"festive-background" + (home ? " is-home" : "")} aria-hidden="true"/>;
}

export function Brand({ href = "/" }: { href?: string }) {
  const t = useWords();
  return <Link href={href} className="brand">
    <span><img src="/art/brand-gift-mark.svg" width="39" height="39" alt="" fetchPriority="high"/></span><strong>{t("appName")}</strong>
  </Link>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const id = useId();
  const t = useWords();
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-dialog-focus]")?.focus();
  }, [dialog]);
  return <dialog ref={setDialog} aria-labelledby={id} onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-body"><div className="section-head"><h2 id={id}>{title}</h2>
      <IconButton label={t("close")} onClick={close}><X size={22}/></IconButton>
    </div>{children}</div>
  </dialog>;
}

export function useConfirmation() {
  const t = useWords();
  const [request, confirm] = useState<{title: string; message: string; action: () => void; danger?: boolean} | null>(null);
  const dialog = request && <Modal title={request.title} close={() => confirm(null)}>
    <p className="muted">{request.message}</p>
    <div className="dialog-actions">
      <Button variant="secondary" data-dialog-focus onClick={() => confirm(null)}>{t("cancel")}</Button>
      <Button variant={request.danger ? "danger" : "primary"} onClick={() => { confirm(null); request.action(); }}>{t("confirm")}</Button>
    </div>
  </Modal>;
  return { confirm, dialog };
}

export function TextLinks({ value }: { value: string }) {
  const parts = value.split(/(https?:\/\/[^\s<>"']+)/gi);
  return <>{parts.map((part, index) => index % 2
    ? <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a>
    : part)}</>;
}

export async function uploadFile(group: string, file: Blob) {
  if (file.size > 5 * 1024 * 1024 || !file.size) throw Error("invalid_file");
  const { url, id } = await api<{ url: string; id: string }>("upload", { group, contentType: file.type });
  const form = new FormData();
  form.append("cacheControl", "0");
  form.append("", file);
  const result = await fetch(url, { method: "PUT", body: form, headers: { "x-upsert": "false" } });
  if (!result.ok) throw Error("upload_failed");
  return id;
}
