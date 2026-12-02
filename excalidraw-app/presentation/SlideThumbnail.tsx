import { frameToolIcon } from "@excalidraw/excalidraw/components/icons";
import { useEffect, useRef, useState } from "react";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { renderSlideSvg } from "./presentationState";
import { getFrameContentSignature } from "./slideUtils";

import type { ResolvedSlide } from "./types";

type Thumbnail = { key: string; url: string };
// Limit retained image data across sidebar tab switches. Editors are independent.
const thumbnailCaches = new WeakMap<
  ExcalidrawImperativeAPI,
  Map<string, Thumbnail>
>();

export const SlideThumbnail = ({
  api,
  frame,
  childrenInFrame,
  className,
  eager = false,
  sourceDocument,
  alt = "",
}: {
  api: ExcalidrawImperativeAPI;
  frame: ResolvedSlide["frame"];
  childrenInFrame: readonly NonDeletedExcalidrawElement[];
  className: string;
  eager?: boolean;
  sourceDocument?: Document;
  alt?: string;
}) => {
  const files = api.getFiles();
  const background = api.getAppState().viewBackgroundColor;
  const fileVersions = childrenInFrame.flatMap((el) => {
    if (el.type !== "image" || !el.fileId) {
      return [];
    }
    const file = files[el.fileId];
    return [file ? file.version ?? file.created : "missing"];
  });
  const signature = `${getFrameContentSignature(
    frame,
    childrenInFrame,
  )}|${fileVersions.join(",")}|${background}`;
  const container = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(eager);
  const [preview, setPreview] = useState<Thumbnail | undefined>(() =>
    thumbnailCaches.get(api)?.get(frame.id),
  );

  useEffect(() => {
    const node = container.current;
    const ownerWindow = node?.ownerDocument.defaultView;
    if (eager || !node || !ownerWindow?.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new ownerWindow.IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "100px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager]);

  useEffect(() => {
    const doc = sourceDocument ?? container.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!visible || !doc || !win || preview?.key === signature) {
      return;
    }
    let cancelled = false;
    const timeout = win.setTimeout(
      async () => {
        try {
          const svg = await renderSlideSvg(
            frame,
            api.getSceneElements(),
            api.getFiles(),
            api.getAppState().viewBackgroundColor,
            doc,
          );
          if (!cancelled) {
            const image = {
              key: signature,
              url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                svg,
              )}`,
            };
            const cache =
              thumbnailCaches.get(api) ?? new Map<string, Thumbnail>();
            cache.delete(frame.id);
            cache.set(frame.id, image);
            if (cache.size > 48) {
              const oldest = cache.keys().next();
              if (!oldest.done) {
                cache.delete(oldest.value);
              }
            }
            thumbnailCaches.set(api, cache);
            setPreview(image);
          }
        } catch {
          if (!cancelled) {
            setPreview({ key: signature, url: "" });
          }
        }
      },
      eager ? 0 : 160,
    );
    return () => {
      cancelled = true;
      win.clearTimeout(timeout);
    };
  }, [api, frame, signature, visible, preview?.key, eager, sourceDocument]);

  return (
    <span className={className} ref={container}>
      {preview?.url ? (
        <img src={preview.url} alt={alt} draggable={false} />
      ) : (
        <span aria-hidden="true">{frameToolIcon}</span>
      )}
    </span>
  );
};
