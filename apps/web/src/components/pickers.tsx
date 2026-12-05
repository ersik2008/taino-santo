"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useWords } from "./ui";

export function usePicker() {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus({ preventScroll: true });
  }, []);
  return {
    id, trigger, open, close,
    show: () => setOpen(true),
    toggle: () => setOpen(current => !current)
  };
}

export function PickerPopup({ id, trigger, close, className, matchWidth, alignEnd, children }: {
  id: string; trigger: RefObject<HTMLButtonElement | null>; close: (returnFocus?: boolean) => void;
  className?: string; matchWidth?: boolean; alignEnd?: boolean; children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = panel.current;
    const anchor = trigger.current;
    if (!element || !anchor) return;
    element.showPopover?.();
    const viewport = window.visualViewport;
    const navigation = document.querySelector(".site-nav");
    const margin = 8;
    let frame = 0;

    function position() {
      if (!element || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const leftEdge = (viewport?.offsetLeft ?? 0) + margin;
      const rightEdge = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? document.documentElement.clientWidth) - margin;
      const topEdge = (viewport?.offsetTop ?? 0) + margin;
      const railTop = navigation && getComputedStyle(navigation).position === "fixed" ? navigation.getBoundingClientRect().top : Infinity;
      const bottomEdge = Math.min(
        (viewport?.offsetTop ?? 0) + (viewport?.height ?? document.documentElement.clientHeight),
        railTop
      ) - margin;
      if (rect.bottom < topEdge || rect.top > bottomEdge || !rect.width) {
        close(false);
        return;
      }

      const limit = Math.max(0, rightEdge - leftEdge);
      element.style.maxWidth = limit + "px";
      if (matchWidth) element.style.minWidth = Math.min(limit, rect.width) + "px";
      const above = rect.top - margin - topEdge;
      const below = bottomEdge - rect.bottom - margin;
      const flip = element.scrollHeight + 2 > below && above > below;
      element.style.maxHeight = Math.max(0, flip ? above : below) + "px";
      const width = element.offsetWidth;
      const left = alignEnd ? rect.right - width : rect.left;
      element.style.left = Math.max(leftEdge, Math.min(left, rightEdge - width)) + "px";
      element.style.top = (flip ? rect.top - margin - element.offsetHeight : rect.bottom + margin) + "px";
    }

    position();
    element.querySelector<HTMLElement>("[data-picker-focus]")?.focus({ preventScroll: true });
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !anchor.contains(event.target) && !element.contains(event.target)) close(false);
    };
    const update = (event: Event) => {
      if (event.target instanceof Node && element.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      if (element.hidePopover && element.matches(":popover-open")) element.hidePopover();
    };
  }, [trigger, close, matchWidth, alignEnd]);

  return <div id={id} className={["picker-popup", className].filter(Boolean).join(" ")} popover="manual" ref={panel}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>{children}</div>;
}

export type PickerOption<Value extends string> = { value: Value; label: string; lang?: string };

export function PickerOptions<Value extends string>({ options, value, select, label, menu, compact, initialFocus = true }: {
  options: readonly PickerOption<Value>[]; value: string; select: (value: Value) => void;
  label: string; menu?: boolean; compact?: boolean; initialFocus?: boolean;
}) {
  const [focused, setFocused] = useState(value);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", at: 0 });
  const selected = options.find(option => option.value === value) ?? options[0];
  const current = options.some(option => option.value === focused) ? focused : selected?.value;

  useLayoutEffect(() => {
    queueMicrotask(() => {
      const element = list.current;
      const option = element?.querySelector<HTMLElement>("[aria-selected=true], [aria-checked=true]");
      if (element && option) element.scrollTop = option.offsetTop - (element.clientHeight - option.offsetHeight) / 2;
    });
  }, [value]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!options.length) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
    const index = buttons.findIndex(button => button === document.activeElement);
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % options.length; break;
      case "ArrowUp": next = (index + options.length - 1) % options.length; break;
      case "Home": next = 0; break;
      case "End": next = options.length - 1; break;
      default: {
        if (event.key.length !== 1 || event.key === " " || event.altKey || event.ctrlKey || event.metaKey) return;
        const now = performance.now();
        const letter = event.key.toLocaleLowerCase();
        const previous = now - search.current.at < 650 ? search.current.text : "";
        const text = previous === letter && /^[^0-9]$/.test(letter) ? letter : previous + letter;
        search.current = { text, at: now };
        const lookup = (query: string) => {
          for (let offset = 1; offset <= options.length; offset++) {
            const candidate = (index + offset) % options.length;
            if (options[candidate].label.toLocaleLowerCase().startsWith(query)) return candidate;
          }
          return -1;
        };
        next = lookup(text);
        if (next < 0 && text !== letter) {
          search.current.text = letter;
          next = lookup(letter);
        }
        if (next < 0) return;
      }
    }
    event.preventDefault();
    buttons[next]?.focus();
  }

  return <div className={"picker-options" + (compact ? " picker-options-compact" : "")} ref={list}
    role={menu ? "menu" : "listbox"} aria-label={label} onKeyDown={navigate}>
    {options.map(option => <button key={option.value} className="picker-option" type="button" lang={option.lang}
      role={menu ? "menuitemradio" : "option"} aria-selected={menu ? undefined : value === option.value}
      aria-checked={menu ? value === option.value : undefined} tabIndex={current === option.value ? 0 : -1}
      data-picker-focus={initialFocus && selected?.value === option.value ? "" : undefined}
      onFocus={() => setFocused(option.value)} onClick={() => select(option.value)}>
      <span>{option.label}</span>{!compact && value === option.value && <Check size={17} aria-hidden="true"/>}
    </button>)}
  </div>;
}

export function SelectField<Value extends string>({ label, value, options, change }: {
  label: string; value: string; options: readonly PickerOption<Value>[]; change: (value: Value) => void;
}) {
  const t = useWords();
  const picker = usePicker();
  const selected = options.find(option => option.value === value);
  return <div className="picker-field">
    <span className="picker-label" id={picker.id + "-label"}>{label}</span>
    <button className="picker-trigger" type="button" ref={picker.trigger} disabled={!options.length}
      aria-haspopup="listbox" aria-expanded={picker.open} aria-controls={picker.open ? picker.id : undefined}
      aria-labelledby={picker.id + "-label " + picker.id + "-value"} onClick={picker.toggle} onKeyDown={event => {
        if (!picker.open && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); picker.show(); }
      }}>
      <span id={picker.id + "-value"} className={selected ? undefined : "muted"}>{selected?.label ?? t("chooseOption")}</span>
      <ChevronDown size={17} aria-hidden="true"/>
    </button>
    {picker.open && <PickerPopup id={picker.id} trigger={picker.trigger} close={picker.close} matchWidth>
      <PickerOptions label={label} options={options} value={value} select={next => { change(next); picker.close(); }}/>
    </PickerPopup>}
  </div>;
}
