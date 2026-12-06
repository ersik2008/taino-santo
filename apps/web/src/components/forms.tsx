
"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CalendarDays, ChevronDown, Gift, Minus, Plus, Shuffle, UserRound, X } from "lucide-react";
import { avatarId, avatars, type AvatarId, type Group, type Locale, type Schedule, type WishlistInput, type WishPricePreview } from "@/model";
import { api, AvatarImage, Button, EmptyState, errorCode, IconButton, Notice, useLocale, useWords } from "./ui";
import { localInputDate } from "./words";
import { ScheduleDates } from "./schedule-dates";
import { SelectField } from "./pickers";
import { money } from "./wish-budget";

const profileSuggestions: { avatar: AvatarId; names: Record<Locale, string> }[] = [
  { avatar: "nutcracker", names: { ru: "Щелкунчик", kk: "Жаңғақ шаққыш", en: "Nutcracker" } },
  { avatar: "elf-postal", names: { ru: "Эльф-почтальон", kk: "Эльф пошташы", en: "Elf Postmaster" } },
  { avatar: "gingerbread", names: { ru: "Пряничный человечек", kk: "Зімбір адамшасы", en: "Gingerbread Person" } },
  { avatar: "lantern-snowman", names: { ru: "Снеговик с фонариком", kk: "Шам ұстаған аққала", en: "Lantern Snowman" } },
  { avatar: "snow-fairy", names: { ru: "Снежная фея", kk: "Қар перісі", en: "Snow Fairy" } },
  { avatar: "festive-gnome", names: { ru: "Праздничный гном", kk: "Мерекелік гном", en: "Festive Gnome" } },
  { avatar: "penguin-musician", names: { ru: "Пингвин-музыкант", kk: "Пингвин музыкант", en: "Penguin Musician" } },
  { avatar: "bell-reindeer", names: { ru: "Олень с бубенцами", kk: "Қоңыраулы бұғы", en: "Reindeer with Bells" } },
  { avatar: "winter-owl", names: { ru: "Сова в зимней шапке", kk: "Қысқы баскиімді үкі", en: "Owl in a Winter Hat" } },
  { avatar: "star-keeper", names: { ru: "Хранитель звезды", kk: "Жұлдыз сақшысы", en: "Star Keeper" } },
  { avatar: "living-ornament", names: { ru: "Ожившая ёлочная игрушка", kk: "Жанданған шырша ойыншығы", en: "Living Christmas Ornament" } },
  { avatar: "surprise-gift", names: { ru: "Подарок-сюрприз", kk: "Сыйлық-сюрприз", en: "Surprise Gift" } }
];
export function suggestedProfile(locale: Locale) {
  const suggestion = profileSuggestions[Math.floor(Math.random() * profileSuggestions.length)];
  return { name: suggestion.names[locale], avatar: suggestion.avatar };
}

export function ProfileFields({ profile, change }: {
  profile: {name: string; avatar: string}; change: (profile: {name: string; avatar: string}) => void
}) {
  const t = useWords();
  const locale = useLocale();
  return <div className="stack profile-fields">
    <div className="profile-preview"><AvatarImage avatar={profile.avatar} className="avatar large"/>
      <strong>{profile.name || t("profileNickname")}</strong>
    </div>
    <label>{t("profileNickname")}<input required maxLength={50} placeholder={t("profileNameHint")} autoComplete="off"
      value={profile.name} onChange={event => change({ ...profile, name: event.target.value })}/></label>
    <fieldset><legend>{t("profileCharacter")}</legend><div className="avatar-picker">{avatars.map(avatar =>
      <button type="button" key={avatar} aria-label={`${t("profileCharacter")}: ${profileSuggestions.find(item => item.avatar === avatar)?.names[locale] ?? avatar}`}
        aria-pressed={avatar === avatarId(profile.avatar)} className="avatar" onClick={() => change({ ...profile, avatar })}>
        <AvatarImage avatar={avatar}/>
      </button>
    )}</div></fieldset>
    <Button variant="quiet" onClick={() => change(suggestedProfile(locale))}><Shuffle size={17}/>{t("shuffle")}</Button>
  </div>;
}

export function ScheduleForm({ group, pending, submit }: {
  group?: Group; pending: boolean; submit: (input: Schedule & {name?: string; avatar?: string; details?: string}) => void
}) {
  const locale = useLocale(), t = useWords();
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);
  const [profile, setProfile] = useState<{name: string; avatar: string}>(() => suggestedProfile(locale));
  const [currency, setCurrency] = useState(group?.currency ?? "KZT");
  const [zone] = useState(() => group?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [drawAt, setDrawAt] = useState(() => localInputDate(group?.drawAt ?? Date.now(), zone));
  const [handoffAt, setHandoffAt] = useState(() => localInputDate(group?.handoffAt ?? Date.now() + 7 * 86400000, zone));

  const datesInvalid = drawAt.length !== 16 || handoffAt.length !== 16 || handoffAt <= drawAt;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const section = group ? form : form.querySelector('[data-step="' + step + '"]');
    const currentFields = section?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (!currentFields) return;
    for (const field of currentFields) {
      if (!field.reportValidity()) return;
    }
    if ((group || step >= 1) && datesInvalid) return;
    if (!group && step < 2) { setStep(step + 1); return; }
    const fields = new FormData(form);
    submit({
      title: String(fields.get("title")), budget: Number(fields.get("budget")), currency,
      capacity: Number(fields.get("capacity")), zone, drawAt, handoffAt, ...(!group ? { ...profile, details: String(fields.get("details")) } : {})
    });
  }

  const steps = [t("setupGroup"), t("setupDates"), t("setupProfile")];
  const StepIcon = [Gift, CalendarDays, UserRound][step];
  const currencies = [{ value: "KZT", label: t("currencyTenge") }, { value: "USD", label: t("currencyDollar") }];
  if (group && !currencies.some(option => option.value === group.currency)) {
    currencies.unshift({ value: group.currency, label: group.currency });
  }
  return <form onSubmit={save} noValidate className={group ? "schedule-settings stack" : "santa-wizard stack"}>
    {!group && <>
      <nav className="setup-progress" aria-label={t("setupProgress")}>{steps.map((label, index) =>
        <span key={label} className={index === step ? "current" : index < step ? "complete" : ""}
          aria-current={index === step ? "step" : undefined}><span/>{label}</span>
      )}</nav>
      <div className="setup-heading"><span className="emblem"><StepIcon size={25}/></span>
        <div><h2 tabIndex={-1} ref={heading}>{steps[step]}</h2>
          <p>{t(step === 0 ? "setupGroupHint" : step === 1 ? "setupDatesHint" : "setupProfileHint")}</p></div>
      </div>
    </>}
    <div className="stack setup-step" data-step="0" hidden={!group && step !== 0}>
      <label>{t("groupName")}<input name="title" maxLength={80} placeholder={t("groupExample")} defaultValue={group?.title} required/></label>
      <div className="form-grid">
        <label>{t("budget")}<input name="budget" type="number" min="0.01" max="9999999999.99" step="0.01" defaultValue={group?.budget} required/></label>
        <SelectField label={t("currency")} value={currency} options={currencies} change={setCurrency}/>
      </div>
      <CapacityField minimum={Math.max(3, group?.people.length ?? 3)} initial={group?.capacity ?? 3}/>
    </div>
    <div className="stack setup-step" data-step="1" hidden={!group && step !== 1}>
      <ScheduleDates drawAt={drawAt} handoffAt={handoffAt} zone={zone}
        changeDraw={setDrawAt} changeHandoff={setHandoffAt}/>
      {datesInvalid && <div className="notice danger" role="alert">{t("datesOrder")}</div>}
    </div>
    {!group && <div className="stack setup-step" data-step="2" hidden={step !== 2}>
      <ProfileFields profile={profile} change={setProfile}/>
      <label>{t("handoffDetails")}<textarea name="details" rows={2} maxLength={1000} placeholder={t("detailsExample")}/></label>
    </div>}
    <div className="setup-actions">
      {!group && step > 0 && <Button variant="quiet" disabled={pending} onClick={() => setStep(step - 1)}>{t("setupBack")}</Button>}
      <Button type="submit" pending={pending} disabled={(Boolean(group) || step === 1) && datesInvalid}>
        {!group && step === 2 && <Gift size={20}/>}
        {t(group ? "save" : step < 2 ? "setupNext" : "create")}
      </Button>
    </div>
  </form>;
}

function CapacityField({ minimum, initial }: {minimum: number; initial: number}) {
  const t = useWords();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return <div className="quantity-field">
    <label htmlFor={id}>{t("capacityLabel")}</label>
    <div className="quantity-control">
      <input ref={input} id={id} name="capacity" type="number" min={minimum} max={64} defaultValue={initial} required/>
      <IconButton label={t("decreasePlaces")} onClick={() => input.current?.stepDown()}><Minus size={17}/></IconButton>
      <IconButton label={t("increasePlaces")} onClick={() => input.current?.stepUp()}><Plus size={17}/></IconButton>
    </div>
  </div>;
}

type WishDraft = { id: string; title: string; note: string; link: string; price: string };

export function WishlistEditor({ group, save, busy }: { group: Group; save: (wishes: WishlistInput) => void; busy: boolean }) {
  const t = useWords(), locale = useLocale();
  const [checkingPrices, setCheckingPrices] = useState(0);
  const [draft, setDraft] = useState(() => ({
    ...group.self.wishes, items: group.self.wishes.items.map(({ title, note, link, estimatedPrice }) => ({
      title, note, link, price: estimatedPrice == null ? "" : String(estimatedPrice), id: crypto.randomUUID()
    }))
  }));
  return <form className="stack" onSubmit={event => {
    event.preventDefault();
    if (!busy && !checkingPrices) save({ ...draft, items: draft.items.map(({ title, note, link, price }) => ({ title, note, link, estimatedPrice: Number(price) })) });
  }}>
    <p className="muted">{t("wishesHint")}</p>
    <p><strong>{t("budget")}</strong> · {money(group.budget, group.currency, locale)}</p>
    {!draft.items.length && <EmptyState icon={Gift} title={t("noWishes")}/>}
    {draft.items.map(item => <WishlistRow key={item.id} item={item} group={group} busy={busy}
      checkingChange={delta => setCheckingPrices(count => count + delta)}
      change={fields => setDraft(previous => ({ ...previous, items: previous.items.map(row => row.id === item.id ? { ...row, ...fields } : row) }))}
      remove={() => setDraft(previous => ({ ...previous, items: previous.items.filter(row => row.id !== item.id) }))}/>)}
    {draft.items.length < 20 && <Button variant="secondary" disabled={busy} onClick={() => setDraft(previous => ({
      ...previous, items: [...previous.items, { id: crypto.randomUUID(), title: "", note: "", link: "", price: "" }]
    }))}><Plus size={18}/>{t("addWish")}</Button>}
    {(["sizes","avoid"] as const).map(key => <label key={key}>{t(key)}<textarea rows={2} maxLength={key === "sizes" ? 250 : 500}
      disabled={busy} value={draft[key]} onChange={event => {
        const value = event.target.value; setDraft(previous => ({ ...previous, [key]: value }));
      }}/></label>)}
    <Button type="submit" pending={busy} disabled={checkingPrices > 0}>{t("save")}</Button>
  </form>;
}

function WishlistRow({ item, group, busy, change, remove, checkingChange }: {
  item: WishDraft; group: Group; busy: boolean; change: (fields: Partial<WishDraft>) => void; remove: () => void;
  checkingChange: (delta: number) => void
}) {
  const t = useWords(), locale = useLocale();
  const linkField = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<WishPricePreview | null>(null);
  const [error, setError] = useState("");
  const format = (amount: number) => money(amount, group.currency, locale);
  const amount = Math.max(Number(item.price) || 0, preview?.matches ? preview.quote?.amount ?? 0 : 0);

  async function checkLink() {
    if (!linkField.current?.reportValidity()) return;
    setChecking(true); checkingChange(1); setError(""); setPreview(null);
    try {
      const result = await api<WishPricePreview>("wish_price", { group: group.id, title: item.title, link: item.link });
      setPreview(result);
      if (result.matches && result.quote) change({
        title: item.title.trim() || result.quote.title.slice(0, 100), price: item.price || String(result.quote.amount)
      });
    } catch (error) { setError(errorCode(error)); }
    finally { setChecking(false); checkingChange(-1); }
  }

  function editProduct(fields: Partial<WishDraft>) {
    setPreview(null); setError(""); change(fields);
  }

  return <div className="subcard stack wish-item">
    <div className="field-remove"><label>{t("wishTitle")}
      <input required maxLength={100} disabled={busy} readOnly={checking} value={item.title} onChange={event => editProduct({ title: event.target.value })}/>
    </label><IconButton label={t("remove")} disabled={busy || checking} onClick={remove}><X size={18}/></IconButton></div>
    <label>{t("note")}<input maxLength={300} disabled={busy} value={item.note} onChange={event => change({ note: event.target.value })}/></label>
    <label>{t("link")}<input ref={linkField} type="url" maxLength={1000} disabled={busy} readOnly={checking} value={item.link}
      onChange={event => editProduct({ link: event.target.value })}/></label>
    {item.link && <Button variant="secondary" disabled={busy} pending={checking} onClick={() => void checkLink()}>{t("wishCheckLink")}</Button>}
    <label>{t("wishPrice")} · {group.currency}<input type="number" inputMode="decimal" required min="0.01" max="9999999999.99" step="0.01"
      disabled={busy} readOnly={checking} value={item.price} onChange={event => change({ price: event.target.value })}/></label>
    {preview && <Notice>{preview.quote ? preview.matches
      ? t("wishLinked", { amount: format(preview.quote.amount), title: preview.quote.title })
      : t("wishLinkMismatch", { title: preview.quote.title }) : t("wishLinkUnavailable")}</Notice>}
    {amount > group.budget && <Notice>{t("wishOverLimit", { amount: format(amount), budget: format(group.budget) })}</Notice>}
    <Notice error={error}/>
  </div>;
}

export function Expand({ label, children, id }: { label: ReactNode; children: ReactNode; id?: string }) {
  return <details className="expand" id={id}><summary><span>{label}</span><ChevronDown className="disclosure-arrow" size={17} aria-hidden="true"/>
  </summary><div className="expand-content">{children}</div></details>;
}
