"use client";

// Dropdown menu de uiarc (https://uiarc.dev/components/dropdown-menu), copiado del registro.
// Cambios para usarlo también como selector en formularios: `id` y `className` del botón,
// `field` (ancho completo y alto de campo, menú del ancho del botón) y `selected` (marca la
// opción elegida con un check). En pantallas táctiles se abre al tocar (click) y no al apoyar
// el dedo (pointerdown, como Radix): así deslizar la página por encima no lo abre.

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, ReactNode } from "react";
import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./dropdown-menu.module.css";

export interface DropdownItem {
  label: string;
  onSelect?: () => void;
  disabled?: boolean;
  icon?: ReactNode;
  destructive?: boolean;
  separatorBefore?: boolean;
  selected?: boolean;
}
export interface DropdownMenuProps {
  label: string;
  items: DropdownItem[];
  icon?: ReactNode;
  id?: string;
  className?: string;
  field?: boolean;
  "aria-label"?: string;
}

type Highlight = { top: number; height: number; danger: boolean; glide: boolean };

/** A new trigger label rises in while the old one leaves, and the trigger width springs to the measured text instead of snapping. */
function TriggerLabel({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const measure = useRef<HTMLSpanElement>(null);
  const measured = useRef<string | null>(null);
  const [size, setSize] = useState<{ width: number | "auto"; animate: boolean }>({ width: "auto", animate: false });
  useLayoutEffect(() => {
    const node = measure.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const current = node.textContent;
      // Only a text change morphs; the first measure and font swaps settle instantly.
      const animate = measured.current !== null && measured.current !== current;
      measured.current = current;
      setSize({ width: Math.ceil(entry.borderBoxSize?.[0]?.inlineSize ?? node.offsetWidth), animate });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.span className={styles.label} initial={false} animate={{ width: size.width }} transition={size.animate && !reduced ? motionTokens.spring.morph : { duration: 0 }}>
      <span ref={measure} className={styles.labelMeasure} aria-hidden="true">
        {text}
      </span>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={text}
          className={styles.labelText}
          initial={reduced ? false : { opacity: 0, y: "0.3em", filter: `blur(${motionTokens.blur.soft}px)` }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={
            reduced
              ? { opacity: 0, transition: { duration: 0 } }
              : { opacity: 0, y: "-0.3em", filter: `blur(${motionTokens.blur.subtle}px)`, transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] } }
          }
          transition={{ duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

export function DropdownMenu({ label, items, icon, id, className, field = false, "aria-label": ariaLabel }: DropdownMenuProps) {
  const reduced = useReducedMotion();
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const pointer = useRef(false);
  const clearTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(clearTimer.current), []);
  // Radix focuses the highlighted item (pointer or keyboard) and the content when the pointer leaves an item.
  function onMenuFocus(event: FocusEvent<HTMLDivElement>) {
    const item = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[role="menuitem"]') : null;
    window.clearTimeout(clearTimer.current);
    if (!item) {
      // A short grace period keeps the highlight gliding across separators and item gaps.
      clearTimer.current = window.setTimeout(() => setHighlight(null), pointer.current ? 70 : 0);
      return;
    }
    const next = { top: item.offsetTop, height: item.offsetHeight, danger: item.dataset.tone === "danger" };
    const glide = pointer.current;
    setHighlight((current) => ({ ...next, glide: glide && current !== null }));
  }
  const hasSelection = items.some((item) => item.selected !== undefined);
  const [open, setOpen] = useState(false);
  const pointerType = useRef("mouse");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const changeOpen = (next: boolean) => {
    if (next) {
      window.clearTimeout(clearTimer.current);
      setHighlight(null);
    }
    setOpen(next);
  };
  return (
    // modal={false}: con el menú abierto, el botón sigue recibiendo el toque que lo cierra.
    <DropdownPrimitive.Root open={open} onOpenChange={changeOpen} modal={false}>
      <DropdownPrimitive.Trigger
        ref={triggerRef}
        id={id}
        aria-label={ariaLabel}
        className={[styles.trigger, field ? styles.field : "", className ?? ""].filter(Boolean).join(" ")}
        type="button"
        onPointerDown={(event) => {
          pointerType.current = event.pointerType;
          // Radix abre en pointerdown; con el dedo se espera al toque completo (onClick).
          if (event.pointerType !== "mouse") event.preventDefault();
        }}
        onClick={() => {
          if (pointerType.current !== "mouse") changeOpen(!open);
        }}
      >
        {icon && (
          <span className={styles.triggerIcon} aria-hidden="true">
            {icon}
          </span>
        )}
        <TriggerLabel text={label} />
        <ChevronDown className={styles.chevron} size={15} strokeWidth={1.8} aria-hidden="true" />
      </DropdownPrimitive.Trigger>
      <DropdownPrimitive.Portal>
        <DropdownPrimitive.Content
          className={[styles.menu, field ? styles.menuField : ""].filter(Boolean).join(" ")}
          sideOffset={6}
          align={field ? "start" : "end"}
          collisionPadding={12}
          loop
          // Tocar el mismo botón no cuenta como "afuera": lo cierra su propio onClick (o Radix con el mouse).
          onPointerDownOutside={(event) => {
            if (triggerRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          onFocus={onMenuFocus}
          onPointerMoveCapture={() => {
            pointer.current = true;
          }}
          onKeyDownCapture={() => {
            pointer.current = false;
          }}
        >
          {/* One highlight glides between items for the pointer and jumps instantly for the keyboard. */}
          <motion.span
            className={styles.highlight}
            data-tone={highlight?.danger ? "danger" : undefined}
            aria-hidden="true"
            initial={false}
            animate={highlight ? { y: highlight.top, height: highlight.height, opacity: 1 } : { opacity: 0 }}
            transition={{ default: highlight?.glide && !reduced ? motionTokens.spring.morph : { duration: 0 }, opacity: { duration: reduced ? 0 : motionTokens.duration.instant } }}
          />
          {items.map((item, index) => (
            <Fragment key={item.label}>
              {item.separatorBefore && <DropdownPrimitive.Separator className={styles.separator} />}
              <DropdownPrimitive.Item
                className={[styles.item, item.destructive ? styles.destructive : ""].filter(Boolean).join(" ")}
                data-tone={item.destructive ? "danger" : undefined}
                aria-current={item.selected ? "true" : undefined}
                style={{ "--i": index } as CSSProperties}
                disabled={item.disabled}
                onSelect={item.onSelect}
              >
                {item.icon && (
                  <span className={styles.icon} aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                {item.label}
                {hasSelection && (
                  <span className={styles.check} aria-hidden="true">
                    {item.selected && <Check size={16} strokeWidth={2} />}
                  </span>
                )}
              </DropdownPrimitive.Item>
            </Fragment>
          ))}
        </DropdownPrimitive.Content>
      </DropdownPrimitive.Portal>
    </DropdownPrimitive.Root>
  );
}

export default DropdownMenu;
