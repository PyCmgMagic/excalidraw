import clsx from "clsx";
import { checkIcon } from "@excalidraw/excalidraw/components/icons";

import "./Checkbox.scss";

import type { ReactNode } from "react";

/**
 * Editor-styled checkbox. The whole row is one button so the label text is
 * the accessible name and a single hit target, on touch screens too.
 */
export const Checkbox = ({
  checked,
  onChange,
  disabled,
  className,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    disabled={disabled}
    className={clsx("app-checkbox", className, { "is-checked": checked })}
    onClick={() => onChange(!checked)}
  >
    <span className="app-checkbox__box" aria-hidden="true">
      {checkIcon}
    </span>
    <span className="app-checkbox__label">{children}</span>
  </button>
);
