import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { chevronRight } from "@excalidraw/excalidraw/components/icons";

import type { KeyboardEvent, Ref } from "react";

import "./Select.scss";

export type SelectOption<T extends string> = {
  value: T;
  label: string;
};

type SelectProps<T extends string> = {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  "aria-labelledby"?: string;
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
};

const TYPEAHEAD_RESET_MS = 500;

/**
 * Select-only combobox following the WAI-ARIA APG pattern. Focus stays on the
 * trigger while the list is open; the active option is announced through
 * `aria-activedescendant`, so it works inside focus-trapping sidebars too.
 */
export const Select = <T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  ref,
  ...aria
}: SelectProps<T>) => {
  const id = useId();
  const listId = `${id}-list`;
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const [rawActiveIndex, setActiveIndex] = useState(selectedIndex);
  // Options can shrink while the list is open (e.g. a page gets deleted).
  const activeIndex = Math.min(rawActiveIndex, Math.max(0, options.length - 1));
  const typeahead = useRef({ text: "", at: 0 });
  const selected = options.find((option) => option.value === value);
  const optionId = (index: number) => `${id}-option-${index}`;

  const show = (index = selectedIndex) => {
    setActiveIndex(index);
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    setOpen(false);
    if (option && option.value !== value) {
      onChange(option.value);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const doc = root.current?.ownerDocument;
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    doc?.addEventListener("pointerdown", close, true);
    return () => doc?.removeEventListener("pointerdown", close, true);
  }, [open]);

  useEffect(() => {
    if (open) {
      root.current?.ownerDocument
        .getElementById(optionId(activeIndex))
        // jsdom has no layout, so the method is missing there.
        ?.scrollIntoView?.({ block: "nearest" });
    }
    // optionId only depends on the stable `id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  const findByTypeahead = (key: string) => {
    const now = Date.now();
    const state = typeahead.current;
    state.text = now - state.at > TYPEAHEAD_RESET_MS ? key : state.text + key;
    state.at = now;
    const search = state.text.toLocaleLowerCase();
    const start = open ? activeIndex : selectedIndex;
    for (let offset = 1; offset <= options.length; offset++) {
      // Repeating one letter cycles through the options that start with it.
      const index =
        (start + (state.text.length > 1 ? offset - 1 : offset)) %
        options.length;
      if (options[index].label.toLocaleLowerCase().startsWith(search)) {
        return index;
      }
    }
    return -1;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || !options.length) {
      return;
    }
    const last = options.length - 1;
    let handled = true;
    if (!open) {
      switch (event.key) {
        case "ArrowDown":
        case "ArrowUp":
        case "Enter":
        case " ":
          show();
          break;
        case "Home":
          show(0);
          break;
        case "End":
          show(last);
          break;
        default:
          handled = false;
      }
    } else {
      switch (event.key) {
        case "ArrowDown":
          setActiveIndex((index) => Math.min(last, index + 1));
          break;
        case "ArrowUp":
          setActiveIndex((index) => Math.max(0, index - 1));
          break;
        case "PageDown":
          setActiveIndex((index) => Math.min(last, index + 10));
          break;
        case "PageUp":
          setActiveIndex((index) => Math.max(0, index - 10));
          break;
        case "Home":
          setActiveIndex(0);
          break;
        case "End":
          setActiveIndex(last);
          break;
        case "Enter":
        case " ":
          choose(activeIndex);
          break;
        case "Escape":
          setOpen(false);
          break;
        case "Tab":
          choose(activeIndex);
          handled = false;
          break;
        default:
          handled = false;
      }
    }
    if (
      !handled &&
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const index = findByTypeahead(event.key);
      if (index >= 0) {
        if (open) {
          setActiveIndex(index);
        } else {
          choose(index);
        }
      }
      handled = true;
    }
    if (handled) {
      event.preventDefault();
      // Keep Escape from also closing the surrounding sidebar.
      event.stopPropagation();
    }
  };

  return (
    <div className={clsx("app-select", className)} ref={root}>
      <button
        {...aria}
        ref={ref}
        type="button"
        role="combobox"
        className="app-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(activeIndex) : undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!root.current?.contains(event.relatedTarget as Node | null)) {
            setOpen(false);
          }
        }}
      >
        <span className="app-select__value">{selected?.label}</span>
        <span className="app-select__chevron" aria-hidden="true">
          {chevronRight}
        </span>
      </button>
      <ul
        id={listId}
        role="listbox"
        className="app-select__list"
        hidden={!open}
        aria-labelledby={aria["aria-labelledby"]}
        aria-label={aria["aria-label"]}
        tabIndex={-1}
      >
        {options.map((option, index) => (
          <li
            key={option.value}
            id={optionId(index)}
            role="option"
            aria-selected={option.value === value}
            className={clsx("app-select__option", {
              "is-active": open && index === activeIndex,
            })}
            // Keep focus on the trigger while picking with the pointer.
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={() => setActiveIndex(index)}
            onClick={() => choose(index)}
          >
            {option.label}
          </li>
        ))}
      </ul>
    </div>
  );
};
