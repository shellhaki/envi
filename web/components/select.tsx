"use client";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "@/components/icons";

export type SelectOption = { value: string; label: string };

// Pointer-down inside the menu must not move focus off the trigger (the
// option being picked unmounts with the menu; focus stays put until pick
// puts it back). Module-level so memoized rows keep a stable handler.
const preventMenuPointerDefault = (e: React.PointerEvent) => e.preventDefault();

// Memoized so arrowing/hovering re-renders only the two options whose
// active flag flips, not the whole list.
const SelectOptionRow = memo(function SelectOptionRow({
  option, index, isActive, isSelected, menuId, onHover, onPick,
}: {
  option: SelectOption;
  index: number;
  isActive: boolean;
  isSelected: boolean;
  menuId: string;
  onHover: (index: number) => void;
  onPick: (option: SelectOption) => void;
}) {
  return (
    <div
      id={menuId + "-option-" + index}
      className={"select-option" + (isActive ? " active" : "")}
      role="option"
      aria-selected={isSelected}
      onMouseEnter={() => onHover(index)}
      onPointerDown={preventMenuPointerDefault}
      onClick={() => onPick(option)}
    >
      <Check className="select-check" aria-hidden="true" />
      <span className="select-label">{option.label}</span>
    </div>
  );
});

/**
 * A styled replacement for <select>. The native element renders an OS-drawn
 * menu that ignores CSS entirely, so the menu here is ours.
 *
 * `name` renders a hidden input so this still submits inside a plain <form>
 * read through FormData, exactly like the native element it replaces.
 */
export default function Select({
  options, value, onChange, name, placeholder = "Select…", disabled, ariaLabel, className, onCreate, createLabel = "Create +",
}: {
  options: SelectOption[];
  value?: string;
  onChange?: (value: string) => void;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  onCreate?: () => void;
  createLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<"down" | "up">("down");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);
  const close = useCallback(() => setOpen(false), []);
  // Seed the highlight when opening rather than syncing it from an effect —
  // an effect would set state during render-commit for no added benefit.
  const openMenu = useCallback(() => {
    setActive(onCreate && !options.length ? -1 : Math.max(0, options.findIndex((o) => o.value === value)));
    // Flip up when the menu would run past the viewport bottom (inside a
    // modal near the screen edge it otherwise clips under the dialog).
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const needed = Math.min(268, (options.length + Number(!!onCreate)) * 42 + 10);
      const below = window.innerHeight - rect.bottom;
      setPlacement(below < needed + 12 && rect.top > below ? "up" : "down");
    }
    setOpen(true);
  }, [options, value, onCreate]);

  useEffect(() => {
    if (!open) return;
    // Pointer down rather than click: a click that starts inside the menu and
    // ends outside shouldn't count as "clicked away".
    function onPointerDown(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.stopPropagation(); close(); }
    }
    document.addEventListener("pointerdown", onPointerDown);
    // Capture phase: a bubble-phase listener at document runs after a
    // dialog's React synthetic onKeyDown at the root, so Escape inside a
    // Select in a dialog would close the dialog first. Capture runs before
    // the React root while the menu is open.
    document.addEventListener("keydown", onKey, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [open, close]);

  // Disabling while open dismisses the menu: its options must not stay
  // pickable (pick() also guards, so a raced click cannot fire onChange).
  useEffect(() => { if (disabled && open) queueMicrotask(() => close()); }, [disabled, open, close]);

  // Keep the highlighted option in view when arrowing through a long list.
  useEffect(() => {
    if (!open) return;
    // Menu children are the options in order, so the active one is an
    // index away — no need to collect the whole list on every arrow
    // press. "instant" keeps it in view on the keypress frame instead
    // of smooth-scrolling after the highlight.
    menu.current?.children[active + Number(!!onCreate)]?.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
  }, [open, active, onCreate]);

  const pick = useCallback((option: SelectOption) => {
    if (disabled) return;
    onChange?.(option.value);
    close();
    // The option being picked unmounts with the menu; put focus back on the
    // trigger so keyboard users are not dropped at the top of the page.
    trigger.current?.focus();
  }, [disabled, onChange, close]);
  const hoverOption = useCallback((index: number) => setActive(index), []);

  function onTriggerKey(e: React.KeyboardEvent) {
    // Escape/Tab are handled here in React (not only via the document
    // listener): synthetic stopPropagation at the trigger prevents an
    // ancestor dialog handler from closing the whole dialog, and Tab must
    // dismiss the menu without trapping focus.
    if (e.key === "Escape" && open) { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key === "Tab" && open) { close(); return; }
    if (["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(e.key)) {
      // Home/End jump within the open menu; closed, they keep their default.
      if ((e.key === "Home" || e.key === "End") && !open) return;
      e.preventDefault();
      if (!open) { openMenu(); return; }
      if (e.key === "Enter" || e.key === " ") { if (active === -1 && onCreate) { close(); onCreate(); return; } const o = options[active]; if (o) pick(o); return; }
      if (options.length === 0) return;
      if (e.key === "Home") { setActive(onCreate ? -1 : 0); return; }
      if (e.key === "End") { setActive(options.length - 1); return; }
      setActive((i) => {
        const next = e.key === "ArrowDown" ? i + 1 : i - 1;
        const first = onCreate ? -1 : 0;
        return next < first ? options.length - 1 : next >= options.length ? first : next;
      });
    }
  }

  return (
    <div className={"select" + (className ? " " + className : "")} ref={root} onBlur={(e) => { if (open && !root.current?.contains(e.relatedTarget as Node | null)) close(); }}>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <button
        type="button"
        ref={trigger}
        className={`select-trigger${selected ? "" : " placeholder"}`}
        onClick={() => { if (disabled) return; if (open) close(); else openMenu(); }}
        onKeyDown={onTriggerKey}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-activedescendant={open && onCreate && active === -1 ? menuId + "-create" : open && options[active] ? `${menuId}-option-${active}` : undefined}
        aria-label={ariaLabel}
      >
        <span className="select-value">{selected?.label ?? placeholder}</span>
        <ChevronDown className="select-caret" aria-hidden="true" />
      </button>

      {open && (
        <div className="select-menu" data-placement={placement} role="listbox" id={menuId} ref={menu} aria-label={ariaLabel}>
          {onCreate && <div id={menuId + "-create"} onPointerMove={() => setActive(-1)} className={"select-option select-create" + (active === -1 ? " active" : "")} role="option" aria-selected="false"
            onPointerDown={preventMenuPointerDefault}
            onClick={() => { close(); onCreate(); }}>
            <span className="select-label">{createLabel}</span>
          </div>}
          {options.length === 0 && !onCreate && <div className="select-option" aria-disabled="true">No options</div>}
          {options.map((option, i) => (
            <SelectOptionRow
              key={option.value}
              option={option}
              index={i}
              isActive={i === active}
              isSelected={option.value === value}
              menuId={menuId}
              onHover={hoverOption}
              onPick={pick}
            />
          ))}
        </div>
      )}
    </div>
  );
}
