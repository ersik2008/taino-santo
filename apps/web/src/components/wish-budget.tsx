"use client";

import { ExternalLink, Gift } from "lucide-react";
import type { Group, Locale, WishPrice } from "@/model";
import { useLocale, useWords } from "./ui";

type Budget = Pick<Group, "budget" | "currency">;
type Item = WishPrice & { title: string; note?: string; link?: string; hasLink?: boolean };

export function money(amount: number, currency: string, locale: Locale) {
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
}

export function WishBudgetDetails({ price, group, hasLink }: { price: WishPrice; group: Budget; hasLink: boolean }) {
  const t = useWords(), locale = useLocale();
  const format = (amount: number) => money(amount, group.currency, locale);
  const status = price.status ?? "unconfirmed";
  const evidence = Math.max(price.linkMismatch ? 0 : price.linkQuote?.amount ?? 0, price.marketPrice ?? 0);
  const highest = Math.max(price.estimatedPrice ?? 0, evidence);
  return <div className="wish-budget-details">
    <span className={`tag wish-status ${status}`}>{t(status)}</span>
    {price.estimatedPrice != null && <small>{t("wishEntered", { amount: format(price.estimatedPrice) })}</small>}
    {price.linkQuote && !price.linkMismatch && <small>{t("wishLinked", { amount: format(price.linkQuote.amount), title: price.linkQuote.title })}</small>}
    {price.marketPrice != null && <small>{t("wishMarket", { amount: format(price.marketPrice) })}</small>}
    {price.linkMismatch ? <small>{t("wishLinkMismatch", { title: price.linkQuote?.title ?? "" })}</small>
      : hasLink && !price.linkQuote && <small>{t("wishLinkUnavailable")}</small>}
    {price.estimatedPrice != null && price.estimatedPrice * 2 < evidence && <small>{t("wishLowEstimate")}</small>}
    {status === "over_budget" && <small>{t("wishOverLimit", { amount: format(highest), budget: format(group.budget) })}</small>}
  </div>;
}

export function WishlistItems({ items, group }: { items: Item[]; group: Budget }) {
  const t = useWords();
  return items.map((item, index) => <div className="subcard wish-item" key={index}>
    <Gift className="wish-gift" size={17}/> <strong>{item.title}</strong>
    <WishBudgetDetails price={item} group={group} hasLink={item.hasLink ?? Boolean(item.link)}/>
    {item.note && <p>{item.note}</p>}
    {item.link && <a className="wish-link" href={item.link} target="_blank" rel="noreferrer">{t("link")}<ExternalLink size={14} aria-hidden="true"/></a>}
  </div>);
}
