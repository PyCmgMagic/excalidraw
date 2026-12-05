import { useI18n } from "@excalidraw/excalidraw/i18n";

import { appJotaiStore, useAtom, useAtomValue } from "../app-jotai";
import { Checkbox } from "../components/Checkbox";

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
    <Checkbox
      className="scene-file-comments-option"
      checked={included}
      disabled={!hydrated || !threads.length}
      onChange={setIncluded}
    >
      {t("comments.includeInSceneFile")}
    </Checkbox>
  );
};
