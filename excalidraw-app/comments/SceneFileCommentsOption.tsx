import { useI18n } from "@excalidraw/excalidraw/i18n";

import { appJotaiStore, useAtom, useAtomValue } from "../app-jotai";

import {
  commentsHydratedAtom,
  commentThreadsAtom,
  includeCommentsInFileAtom,
} from "./commentsState";

const store = { store: appJotaiStore };

export const SceneFileCommentsOption = () => {
  const { t } = useI18n();
  const hydrated = useAtomValue(commentsHydratedAtom, store);
  const threads = useAtomValue(commentThreadsAtom, store);
  const [included, setIncluded] = useAtom(includeCommentsInFileAtom, store);
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.5em",
        marginBlock: "0.5em",
      }}
    >
      <input
        type="checkbox"
        checked={included}
        disabled={!hydrated || !threads.length}
        onChange={(event) => setIncluded(event.target.checked)}
      />
      {t("comments.includeInSceneFile")}
    </label>
  );
};
