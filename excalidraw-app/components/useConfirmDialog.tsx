import { useCallback, useEffect, useRef, useState } from "react";
import ConfirmDialog from "@excalidraw/excalidraw/components/ConfirmDialog";

import type { ReactNode } from "react";

export type ConfirmRequest = {
  title: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
};

type PendingConfirm = ConfirmRequest & {
  resolve: (confirmed: boolean) => void;
};

/**
 * Editor-styled replacement for `window.confirm`.
 *
 * `confirm()` resolves with the user's choice, and `dialog` must be rendered
 * inside the editor so the dialog picks up its theme and portal container.
 * A request still open when the owner unmounts resolves as cancelled.
 */
export const useConfirmDialog = () => {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(confirmed);
  }, []);

  const confirm = useCallback(
    (request: ConfirmRequest) =>
      new Promise<boolean>((resolve) => {
        // Only one question at a time: a newer request supersedes the old one.
        pendingRef.current?.resolve(false);
        const next = { ...request, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  useEffect(() => () => pendingRef.current?.resolve(false), []);

  const dialog = pending ? (
    <ConfirmDialog
      title={pending.title}
      confirmText={pending.confirmText}
      cancelText={pending.cancelText}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    >
      <p>{pending.message}</p>
    </ConfirmDialog>
  ) : null;

  return { confirm, dialog };
};
