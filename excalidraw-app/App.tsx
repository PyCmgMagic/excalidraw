import {
  Excalidraw,
  LiveCollaborationTrigger,
  TTDDialogTrigger,
  CaptureUpdateAction,
  reconcileElements,
  useEditorInterface,
  ExcalidrawAPIProvider,
  useExcalidrawAPI,
} from "@excalidraw/excalidraw";
import { trackEvent } from "@excalidraw/excalidraw/analytics";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { CommandPalette } from "@excalidraw/excalidraw/components/CommandPalette/CommandPalette";
import { DEFAULT_CATEGORIES } from "@excalidraw/excalidraw/components/CommandPalette/categories";
import { ErrorDialog } from "@excalidraw/excalidraw/components/ErrorDialog";
import { OverwriteConfirmDialog } from "@excalidraw/excalidraw/components/OverwriteConfirm/OverwriteConfirm";
import { openConfirmModal } from "@excalidraw/excalidraw/components/OverwriteConfirm/OverwriteConfirmState";
import { ShareableLinkDialog } from "@excalidraw/excalidraw/components/ShareableLinkDialog";
import Trans from "@excalidraw/excalidraw/components/Trans";
import {
  APP_NAME,
  EVENT,
  VERSION_TIMEOUT,
  debounce,
  getVersion,
  getFrame,
  isTestEnv,
  preventUnload,
  resolvablePromise,
  isRunningInIframe,
  isDevEnv,
} from "@excalidraw/common";
import polyfill from "@excalidraw/excalidraw/polyfill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import { t } from "@excalidraw/excalidraw/i18n";

import {
  GithubIcon,
  XBrandIcon,
  DiscordIcon,
  ExcalLogo,
  usersIcon,
  exportToPlus,
  messageCircleIcon,
  presentationIcon,
  share,
  youtubeIcon,
} from "@excalidraw/excalidraw/components/icons";
import { isElementLink } from "@excalidraw/element";
import {
  bumpElementVersions,
  restoreAppState,
  restoreElements,
} from "@excalidraw/excalidraw/data/restore";
import { newElementWith } from "@excalidraw/element";
import { isInitializedImageElement } from "@excalidraw/element";
import clsx from "clsx";
import {
  parseLibraryTokensFromUrl,
  useHandleLibrary,
} from "@excalidraw/excalidraw/data/library";

import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type { RestoredDataState } from "@excalidraw/excalidraw/data/restore";
import type {
  NonDeletedExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type {
  AppState,
  ExcalidrawImperativeAPI,
  BinaryFiles,
  ExcalidrawInitialDataState,
  UIAppState,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type { ResolutionType } from "@excalidraw/common/utility-types";
import type { ResolvablePromise } from "@excalidraw/common/utils";

import CustomStats from "./CustomStats";
import {
  Provider,
  useAtom,
  useAtomValue,
  useAtomWithInitialValue,
  appJotaiStore,
} from "./app-jotai";
import {
  FIREBASE_STORAGE_PREFIXES,
  isExcalidrawPlusSignedUser,
  SYNC_BROWSER_TABS_TIMEOUT,
} from "./app_constants";
import { APP_ROUTES } from "./app_routes";
import Collab, {
  collabAPIAtom,
  isCollaboratingAtom,
  isOfflineAtom,
  userToFollowAtom,
} from "./collab/Collab";
import { AppFooter } from "./components/AppFooter";
import { AppMainMenu } from "./components/AppMainMenu";
import { AppWelcomeScreen } from "./components/AppWelcomeScreen";
import {
  ExportToExcalidrawPlus,
  exportToExcalidrawPlus,
} from "./components/ExportToExcalidrawPlus";
import { TopErrorBoundary } from "./components/TopErrorBoundary";

import {
  exportToBackend,
  getCollaborationLinkData,
  importFromBackend,
  isCollaborationLink,
} from "./data";

import { FileStatusStore } from "./data/fileStatusStore";
import {
  getInitialDraftId,
  importFromLocalStorage,
  importUsernameFromLocalStorage,
} from "./data/localStorage";

import { loadFilesFromFirebase } from "./data/firebase";
import {
  LibraryIndexedDBAdapter,
  LibraryLocalStorageMigrationAdapter,
  LocalData,
  localStorageQuotaExceededAtom,
} from "./data/LocalData";
import { ShareDialog, shareDialogStateAtom } from "./share/ShareDialog";
import CollabError, { collabErrorIndicatorAtom } from "./collab/CollabError";
import { useHandleAppTheme } from "./useHandleAppTheme";
import { getPreferredLanguage } from "./app-language/language-detector";
import { useAppLangCode } from "./app-language/language-state";
import DebugCanvas, {
  debugRenderer,
  isVisualDebuggerEnabled,
  loadSavedDebugState,
} from "./components/DebugCanvas";
import { useSimulatedCollaborators } from "./debugCollaborators";
import { AIComponents } from "./components/AI";
import { ExcalidrawPlusIframeExport } from "./ExcalidrawPlusIframeExport";
import { fontProviders } from "./data/googleFonts";

import "./index.scss";

import { ExcalidrawPlusPromoBanner } from "./components/ExcalidrawPlusPromoBanner";
import { AppSidebar } from "./components/AppSidebar";
import {
  ProjectManager,
  projectManagerAtom,
  projectBusyAtom,
  projectReadyAtom,
  projectSaveStateAtom,
} from "./projects/projectManager";
import { CommentPinsOverlay } from "./comments/CommentPinsOverlay";
import { SceneFileCommentsOption } from "./comments/SceneFileCommentsOption";
import {
  activeCommentIdAtom,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  setCommentsScene,
  commentSceneFileData,
  showCommentPinsAtom,
} from "./comments/commentsState";
import { PresentationOverlay } from "./presentation/PresentationOverlay";
import {
  activatePresentationCanvas,
  createSlideFrame,
  exitPresentation,
  flushPresentationConfig,
  hydratePresentationConfig,
  presentationSessionAtom,
  startPresentation,
} from "./presentation/presentationState";
import { getCanvasFrames } from "./presentation/slideUtils";
import { setActiveDocumentId } from "./projects/documentContext";

import type { CollabAPI } from "./collab/Collab";

polyfill();

window.EXCALIDRAW_THROTTLE_RENDER = true;

declare global {
  interface BeforeInstallPromptEventChoiceResult {
    outcome: "accepted" | "dismissed";
  }

  interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<BeforeInstallPromptEventChoiceResult>;
  }

  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}

let pwaEvent: BeforeInstallPromptEvent | null = null;

// Adding a listener outside of the component as it may (?) need to be
// subscribed early to catch the event.
//
// Also note that it will fire only if certain heuristics are met (user has
// used the app for some time, etc.)
window.addEventListener(
  "beforeinstallprompt",
  (event: BeforeInstallPromptEvent) => {
    // prevent Chrome <= 67 from automatically showing the prompt
    event.preventDefault();
    // cache for later use
    pwaEvent = event;
  },
);

let isSelfEmbedding = false;

if (window.self !== window.top) {
  try {
    const parentUrl = new URL(document.referrer);
    const currentUrl = new URL(window.location.href);
    if (parentUrl.origin === currentUrl.origin) {
      isSelfEmbedding = true;
    }
  } catch (error) {
    // ignore
  }
}

const shareableLinkConfirmDialog = {
  title: t("overwriteConfirm.modal.shareableLink.title"),
  description: (
    <Trans
      i18nKey="overwriteConfirm.modal.shareableLink.description"
      bold={(text) => <strong>{text}</strong>}
      br={() => <br />}
    />
  ),
  actionLabel: t("overwriteConfirm.modal.shareableLink.button"),
  color: "danger",
} as const;

const initializeScene = async (opts: {
  initialDraftId: string;
  collabAPI: CollabAPI | null;
  excalidrawAPI: ExcalidrawImperativeAPI;
}): Promise<
  { scene: ExcalidrawInitialDataState | null } & (
    | { isExternalScene: true; id?: string; key?: string }
    | { isExternalScene: false; id?: null; key?: null }
  )
> => {
  const searchParams = new URLSearchParams(window.location.search);
  const id = searchParams.get("id");
  const jsonBackendMatch = window.location.hash.match(
    /^#json=([a-zA-Z0-9_-]+),([a-zA-Z0-9_-]+)$/,
  );
  const externalUrlMatch = window.location.hash.match(/^#url=(.*)$/);

  const localDataState = importFromLocalStorage();

  let scene: Omit<
    RestoredDataState,
    // we're not storing files in the scene database/localStorage, and instead
    // fetch them async from a different store
    "files"
  > & {
    scrollToContent?: boolean;
    customData?: unknown;
  } = {
    elements: restoreElements(localDataState?.elements, null, {
      repairBindings: true,
      deleteInvisibleElements: true,
    }),
    appState: restoreAppState(
      {
        ...localDataState?.appState,
        canvasId: localDataState.appState?.canvasId || opts.initialDraftId,
      },
      null,
    ),
  };

  let roomLinkData = getCollaborationLinkData(window.location.href);
  const isExternalScene = !!(id || jsonBackendMatch || roomLinkData);
  if (isExternalScene) {
    if (
      // don't prompt if scene is empty
      !scene.elements.length ||
      // don't prompt for collab scenes because we don't override local storage
      roomLinkData ||
      // otherwise, prompt whether user wants to override current scene
      (await openConfirmModal(shareableLinkConfirmDialog))
    ) {
      if (jsonBackendMatch) {
        const imported = await importFromBackend(
          jsonBackendMatch[1],
          jsonBackendMatch[2],
        );

        scene = {
          customData: imported.customData,
          elements: bumpElementVersions(
            restoreElements(imported.elements, null, {
              repairBindings: true,
              deleteInvisibleElements: true,
            }),
            localDataState?.elements,
          ),
          appState: restoreAppState(
            {
              ...imported.appState,
              canvasId:
                imported.appState?.canvasId || `share-${jsonBackendMatch[1]}`,
            },
            // local appState when importing from backend to ensure we restore
            // localStorage user settings which we do not persist on server.
            localDataState?.appState,
          ),
        };
      }
      scene.scrollToContent = true;
      if (!roomLinkData) {
        window.history.replaceState({}, APP_NAME, window.location.origin);
      }
    } else {
      // https://github.com/excalidraw/excalidraw/issues/1919
      if (document.hidden) {
        return new Promise((resolve, reject) => {
          window.addEventListener(
            "focus",
            () => initializeScene(opts).then(resolve).catch(reject),
            {
              once: true,
            },
          );
        });
      }

      roomLinkData = null;
      window.history.replaceState({}, APP_NAME, window.location.origin);
    }
  } else if (externalUrlMatch) {
    window.history.replaceState({}, APP_NAME, window.location.origin);

    const url = externalUrlMatch[1];
    try {
      const request = await fetch(window.decodeURIComponent(url));
      const data = await loadFromBlob(await request.blob(), null, null);
      if (
        !scene.elements.length ||
        (await openConfirmModal(shareableLinkConfirmDialog))
      ) {
        return { scene: data, isExternalScene: true };
      }
    } catch (error: any) {
      return {
        scene: {
          appState: {
            errorMessage: t("alerts.invalidSceneUrl"),
          },
        },
        isExternalScene,
      };
    }
  }

  if (roomLinkData && opts.collabAPI) {
    const { excalidrawAPI } = opts;

    const scene = await opts.collabAPI.startCollaboration(roomLinkData);

    return {
      // when collaborating, the state may have already been updated at this
      // point (we may have received updates from other clients), so reconcile
      // elements and appState with existing state
      scene: {
        ...scene,
        appState: {
          ...restoreAppState(
            {
              ...scene?.appState,
              canvasId: `room-${roomLinkData.roomId}`,
              theme: localDataState?.appState?.theme || scene?.appState?.theme,
            },
            excalidrawAPI.getAppState(),
          ),
          // necessary if we're invoking from a hashchange handler which doesn't
          // go through App.initializeScene() that resets this flag
          isLoading: false,
        },
        elements: reconcileElements(
          scene?.elements || [],
          excalidrawAPI.getSceneElementsIncludingDeleted() as RemoteExcalidrawElement[],
          excalidrawAPI.getAppState(),
        ),
      },
      isExternalScene: true,
      id: roomLinkData.roomId,
      key: roomLinkData.roomKey,
    };
  } else if (scene) {
    return isExternalScene && jsonBackendMatch
      ? {
          scene,
          isExternalScene,
          id: jsonBackendMatch[1],
          key: jsonBackendMatch[2],
        }
      : { scene, isExternalScene: false };
  }
  return { scene: null, isExternalScene: false };
};

const AppFeatureOverlays = () => {
  const { active } = useAtomValue(presentationSessionAtom, {
    store: appJotaiStore,
  });

  useEffect(() => {
    if (active) {
      appJotaiStore.set(isPlacingCommentAtom, false);
    }
  }, [active]);

  return (
    <>
      <PresentationOverlay />
      <CommentPinsOverlay hidden={active} />
    </>
  );
};

const ExcalidrawWrapper = () => {
  const excalidrawAPI = useExcalidrawAPI();
  const appRoot = useRef<HTMLDivElement>(null);
  const initialDraftId = useRef<string | null>(null);
  const featureCanvas = useRef<{ id: string; hasElements: boolean } | null>(
    null,
  );
  const shouldAnimateViewport = () =>
    !appRoot.current?.ownerDocument.defaultView?.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;

  const [errorMessage, setErrorMessage] = useState("");
  const isCollabDisabled = isRunningInIframe();

  const { editorTheme, appTheme, setAppTheme } = useHandleAppTheme();

  const [langCode, setLangCode] = useAppLangCode();

  const editorInterface = useEditorInterface();

  // initial state
  // ---------------------------------------------------------------------------

  const initialStatePromiseRef = useRef<{
    promise: ResolvablePromise<ExcalidrawInitialDataState | null>;
  }>({ promise: null! });
  if (!initialStatePromiseRef.current.promise) {
    initialStatePromiseRef.current.promise =
      resolvablePromise<ExcalidrawInitialDataState | null>();
  }

  const debugCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    trackEvent("load", "frame", getFrame());
    // Delayed so that the app has a time to load the latest SW
    setTimeout(() => {
      trackEvent("load", "version", getVersion());
    }, VERSION_TIMEOUT);
  }, []);

  const [, setShareDialogState] = useAtom(shareDialogStateAtom);
  const [collabAPI] = useAtom(collabAPIAtom);
  const [isCollaborating] = useAtomWithInitialValue(isCollaboratingAtom, () => {
    return isCollaborationLink(window.location.href);
  });
  const collabError = useAtomValue(collabErrorIndicatorAtom);
  const projectBusy = useAtomValue(projectBusyAtom);
  const [initializationError, setInitializationError] = useState("");
  const [sceneLoading, setSceneLoading] = useState(false);
  const projectLocked = projectBusy || sceneLoading || !!initializationError;
  const userToFollow = useAtomValue(userToFollowAtom);

  const viewportStatusFrame = useMemo(
    () =>
      userToFollow
        ? {
            border: "var(--color-primary-hover)",
            label: {
              label: (
                <>
                  Following{" "}
                  <span
                    style={{
                      display: "block",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxWidth: 100,
                    }}
                    title={userToFollow.username}
                  >
                    {userToFollow.username}
                  </span>
                </>
              ),
              onClose: () => collabAPI?.setUserToFollow(null),
            },
          }
        : null,
    [userToFollow, collabAPI],
  );

  useHandleLibrary({
    excalidrawAPI,
    adapter: LibraryIndexedDBAdapter,
    // TODO maybe remove this in several months (shipped: 24-03-11)
    migrationAdapter: LibraryLocalStorageMigrationAdapter,
  });

  const [, forceRefresh] = useState(false);

  useEffect(() => {
    if (isDevEnv()) {
      const debugState = loadSavedDebugState();

      if (debugState.enabled && !window.visualDebug) {
        window.visualDebug = {
          data: [],
        };
      } else {
        delete window.visualDebug;
      }
      forceRefresh((prev) => !prev);
    }
  }, [excalidrawAPI]);

  // ?collaborators=<N> — populate the canvas with N static fake
  // collaborators for exercising avatar/UserList UI without a real
  // collab room
  useSimulatedCollaborators(excalidrawAPI);

  // Fetch files before a project becomes editable, so late image requests never
  // write into a different document after a switch.
  const loadImages = useCallback(
    async (
      data: ResolutionType<typeof initializeScene>,
      isInitialLoad = false,
    ) => {
      if (!data.scene) {
        return data.scene;
      }
      const files: BinaryFiles = { ...data.scene.files };
      const fileIds = (data.scene.elements || []).flatMap((element) =>
        isInitializedImageElement(element) &&
        !element.isDeleted &&
        !files[element.fileId]
          ? [element.fileId]
          : [],
      );
      if (!fileIds.length) {
        return { ...data.scene, files };
      }
      const result = collabAPI?.isCollaborating()
        ? await collabAPI.fetchImageFilesFromFirebase({
            elements: data.scene.elements || [],
            forceFetchFiles: true,
          })
        : data.isExternalScene && data.id && data.key
        ? await loadFilesFromFirebase(
            `${FIREBASE_STORAGE_PREFIXES.shareLinkFiles}/${data.id}`,
            data.key,
            fileIds,
          )
        : isInitialLoad && !data.isExternalScene
        ? await LocalData.fileStorage.getFiles(fileIds)
        : null;
      if (result) {
        for (const file of result.loadedFiles) {
          files[file.id] = file;
        }
      }
      if (!collabAPI?.isCollaborating() && fileIds.some((id) => !files[id])) {
        throw new Error(
          "Some images could not be loaded. Your current project has been kept. Try opening the scene again.",
        );
      }
      return { ...data.scene, files };
    },
    [collabAPI],
  );

  useEffect(() => {
    if (!excalidrawAPI || (!isCollabDisabled && !collabAPI)) {
      return;
    }

    const ownerDocument = appRoot.current?.ownerDocument;
    if (!ownerDocument) {
      return;
    }
    const projectManager = new ProjectManager(excalidrawAPI, ownerDocument);
    const draftId = (initialDraftId.current ??= getInitialDraftId(
      ownerDocument.defaultView,
    ));
    projectManager.suspended = !!collabAPI?.isCollaborating();
    appJotaiStore.set(projectManagerAtom, projectManager);
    appJotaiStore.set(projectReadyAtom, false);

    let sceneLoadVersion = 0;
    let hashLoadInProgress = false;
    let pendingHashChange: HashChangeEvent | null = null;
    const initialize = async () => {
      const version = ++sceneLoadVersion;
      try {
        const data = await initializeScene({
          collabAPI,
          excalidrawAPI,
          initialDraftId: draftId,
        });
        if (data.scene?.appState?.errorMessage) {
          setErrorMessage(
            typeof data.scene.appState.errorMessage === "string"
              ? data.scene.appState.errorMessage
              : "Could not open this scene.",
          );
        }
        if (data.isExternalScene && !collabAPI?.isCollaborating()) {
          data.scene = await loadImages(data, true);
        }
        const initial = await projectManager.initialize(
          data.scene || null,
          !!data.isExternalScene || projectManager.suspended,
        );
        const scene = initial.restored
          ? initial.scene
          : await loadImages({ ...data, scene: initial.scene }, true);
        if (projectManager.disposed || version !== sceneLoadVersion) {
          return;
        }
        initialStatePromiseRef.current.promise.resolve(scene);
      } catch (error) {
        if (!projectManager.disposed && version === sceneLoadVersion) {
          projectManager.suspended = true;
          projectManager.ready = false;
          appJotaiStore.set(projectReadyAtom, false);
          setInitializationError(
            error instanceof Error
              ? error.message
              : "Could not open your saved project.",
          );
          initialStatePromiseRef.current.promise.resolve(null);
        }
      }
    };
    void initialize();

    const onHashChange = async (event: HashChangeEvent) => {
      event.preventDefault();
      if (parseLibraryTokensFromUrl() || !projectManager.ready) {
        return;
      }
      if (hashLoadInProgress) {
        pendingHashChange = event;
        ++sceneLoadVersion;
        return;
      }
      hashLoadInProgress = true;
      const version = ++sceneLoadVersion;
      setSceneLoading(true);
      try {
        if (!projectManager.suspended) {
          await projectManager.flush();
        }
        if (projectManager.disposed || version !== sceneLoadVersion) {
          return;
        }
        const targetRoom = getCollaborationLinkData(window.location.href);
        if (
          collabAPI?.isCollaborating() &&
          (!targetRoom ||
            collabAPI.getActiveRoomLink() !== window.location.href)
        ) {
          if (!(await collabAPI.stopCollaboration(false))) {
            return;
          }
        }
        if (projectManager.disposed || version !== sceneLoadVersion) {
          return;
        }
        // Leaving a room restores its previous local project, not the obsolete
        // single-canvas localStorage slot.
        if (!window.location.hash && !window.location.search) {
          return;
        }
        const data = await initializeScene({
          collabAPI,
          excalidrawAPI,
          initialDraftId: draftId,
        });
        const scene = await loadImages(data);
        if (projectManager.disposed || version !== sceneLoadVersion || !scene) {
          return;
        }
        if (collabAPI?.isCollaborating()) {
          excalidrawAPI.resetScene();
          if (scene.files) {
            excalidrawAPI.addFiles(Object.values(scene.files));
          }
          excalidrawAPI.updateScene({
            elements: restoreElements(scene.elements, null, {
              repairBindings: true,
            }),
            appState: {
              ...restoreAppState(scene.appState, null),
              isLoading: false,
            },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
          excalidrawAPI.history.clear();
        } else if (data.isExternalScene) {
          await projectManager.openNative({
            elements: restoreElements(scene.elements, null, {
              repairBindings: true,
            }),
            appState: scene.appState,
            files: scene.files,
            customData: scene.customData,
          });
        } else if (scene.appState?.errorMessage) {
          excalidrawAPI.updateScene({
            appState: { errorMessage: scene.appState.errorMessage },
          });
        }
      } catch (error) {
        excalidrawAPI.setToast({
          message:
            error instanceof Error
              ? error.message
              : "Could not open this scene. Your current project has been kept.",
          closable: true,
        });
      } finally {
        hashLoadInProgress = false;
        if (!projectManager.disposed && pendingHashChange) {
          const nextEvent = pendingHashChange;
          pendingHashChange = null;
          void onHashChange(nextEvent);
        } else if (!projectManager.disposed) {
          setSceneLoading(false);
          excalidrawAPI.updateScene({ appState: { isLoading: false } });
        }
      }
    };

    const syncData = debounce(() => {
      // Share preferences and libraries across tabs, never another tab's drawing.
      if (projectManager.disposed || ownerDocument.hidden || isTestEnv()) {
        return;
      }
      setLangCode(getPreferredLanguage());
      collabAPI?.setUsername(importUsernameFromLocalStorage() || "");
      void LibraryIndexedDBAdapter.load().then((data) => {
        if (data && !projectManager.disposed) {
          excalidrawAPI.updateLibrary({ libraryItems: data.libraryItems });
        }
      });
    }, SYNC_BROWSER_TABS_TIMEOUT);

    const onPageHide = () => {
      LocalData.flushSave();
      void flushPresentationConfig();
      if (projectManager.ready && !projectManager.suspended) {
        void projectManager.flush().catch(() => {});
      }
    };

    const visibilityChange = (event: FocusEvent | Event) => {
      if (event.type === EVENT.BLUR || document.hidden) {
        LocalData.flushSave();
        void flushPresentationConfig();
        if (projectManager.ready && !projectManager.suspended) {
          void projectManager.flush().catch(() => {});
        }
      }
      if (
        event.type === EVENT.VISIBILITY_CHANGE ||
        event.type === EVENT.FOCUS
      ) {
        syncData();
      }
    };

    window.addEventListener(EVENT.HASHCHANGE, onHashChange, false);
    ownerDocument.defaultView?.addEventListener(
      EVENT.PAGE_HIDE,
      onPageHide,
      false,
    );
    window.addEventListener(EVENT.BLUR, visibilityChange, false);
    document.addEventListener(EVENT.VISIBILITY_CHANGE, visibilityChange, false);
    window.addEventListener(EVENT.FOCUS, visibilityChange, false);
    return () => {
      syncData.cancel();
      projectManager.dispose();
      window.removeEventListener(EVENT.HASHCHANGE, onHashChange, false);
      ownerDocument.defaultView?.removeEventListener(
        EVENT.PAGE_HIDE,
        onPageHide,
        false,
      );
      window.removeEventListener(EVENT.BLUR, visibilityChange, false);
      window.removeEventListener(EVENT.FOCUS, visibilityChange, false);
      document.removeEventListener(
        EVENT.VISIBILITY_CHANGE,
        visibilityChange,
        false,
      );
    };
  }, [isCollabDisabled, collabAPI, excalidrawAPI, setLangCode, loadImages]);

  useEffect(() => {
    const unloadHandler = (event: BeforeUnloadEvent) => {
      LocalData.flushSave();

      const manager = appJotaiStore.get(projectManagerAtom);
      if (manager?.ready && !manager.suspended) {
        if (appJotaiStore.get(projectSaveStateAtom) !== "saved") {
          void manager.flush().catch(() => {});
          preventUnload(event);
        }
        return;
      }

      if (
        excalidrawAPI &&
        LocalData.fileStorage.shouldPreventUnload(
          excalidrawAPI.getSceneElements(),
        )
      ) {
        if (import.meta.env.VITE_APP_DISABLE_PREVENT_UNLOAD !== "true") {
          preventUnload(event);
        } else {
          console.warn(
            "preventing unload disabled (VITE_APP_DISABLE_PREVENT_UNLOAD)",
          );
        }
      }
    };
    window.addEventListener(EVENT.BEFORE_UNLOAD, unloadHandler);
    return () => {
      window.removeEventListener(EVENT.BEFORE_UNLOAD, unloadHandler);
    };
  }, [excalidrawAPI]);

  const onChange = (
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
  ) => {
    const projectManager = appJotaiStore.get(projectManagerAtom);
    const { canvasId } = appState;
    // The manager installs complete local metadata atomically. Only room
    // canvases use the upstream lazy activation lifecycle.
    if (projectManager?.suspended && collabAPI?.isCollaborating() && canvasId) {
      const changedCanvas = featureCanvas.current?.id !== canvasId;
      if (
        changedCanvas ||
        (!featureCanvas.current?.hasElements && elements.length > 0)
      ) {
        featureCanvas.current = {
          id: canvasId,
          hasElements: elements.length > 0,
        };
        if (
          changedCanvas &&
          excalidrawAPI &&
          appJotaiStore.get(presentationSessionAtom).active
        ) {
          exitPresentation(excalidrawAPI, appRoot.current?.ownerDocument);
        }
        setActiveDocumentId(canvasId);
        void setCommentsScene(
          canvasId,
          appRoot.current?.ownerDocument,
          false,
          elements,
        );
        void activatePresentationCanvas(
          canvasId,
          getCanvasFrames(elements).map((frame) => frame.id),
        );
      }
    } else {
      featureCanvas.current = null;
    }
    if (projectManager?.ready && !projectManager.suspended) {
      projectManager.observe();
    }
    if (collabAPI?.isCollaborating()) {
      collabAPI.syncElements(elements);
    }

    // this check is redundant, but since this is a hot path, it's best
    // not to evaludate the nested expression every time
    if (!projectManager && !LocalData.isSavePaused()) {
      LocalData.save(elements, appState, files, () => {
        if (excalidrawAPI) {
          let didChange = false;

          const elements = excalidrawAPI
            .getSceneElementsIncludingDeleted()
            .map((element) => {
              if (
                LocalData.fileStorage.shouldUpdateImageElementStatus(element)
              ) {
                const newElement = newElementWith(element, { status: "saved" });
                if (newElement !== element) {
                  didChange = true;
                }
                return newElement;
              }
              return element;
            });

          if (didChange) {
            excalidrawAPI.updateScene({
              elements,
              captureUpdate: CaptureUpdateAction.NEVER,
            });
          }
        }
      });
    }

    // Render the debug scene if the debug canvas is available
    if (debugCanvasRef.current && excalidrawAPI) {
      debugRenderer(
        debugCanvasRef.current,
        appState,
        elements,
        window.devicePixelRatio,
      );
    }
  };

  const [latestShareableLink, setLatestShareableLink] = useState<string | null>(
    null,
  );

  const onExportToBackend = async (
    exportedElements: readonly NonDeletedExcalidrawElement[],
    appState: Partial<AppState>,
    files: BinaryFiles,
  ) => {
    if (exportedElements.length === 0) {
      throw new Error(t("alerts.cannotExportEmptyCanvas"));
    }
    try {
      const { url, errorMessage } = await exportToBackend(
        exportedElements,
        {
          ...appState,
          viewBackgroundColor: appState.exportBackground
            ? appState.viewBackgroundColor
            : getDefaultAppState().viewBackgroundColor,
        },
        files,
      );

      if (errorMessage) {
        throw new Error(errorMessage);
      }

      if (url) {
        setLatestShareableLink(url);
      }
    } catch (error: any) {
      if (error.name !== "AbortError") {
        const { width, height } = appState;
        console.error(error, {
          width,
          height,
          devicePixelRatio: window.devicePixelRatio,
        });
        throw new Error(error.message);
      }
    }
  };

  const renderCustomStats = (
    elements: readonly NonDeletedExcalidrawElement[],
    appState: UIAppState,
  ) => {
    return (
      <CustomStats
        setToast={(message) => excalidrawAPI!.setToast({ message })}
        appState={appState}
        elements={elements}
      />
    );
  };

  const isOffline = useAtomValue(isOfflineAtom);
  const isCollabAvailable =
    !isCollabDisabled && (!isOffline || isCollaborating);

  useEffect(() => {
    if (!isCollabAvailable) {
      setShareDialogState({ isOpen: false });
    }
  }, [isCollabAvailable, setShareDialogState]);

  const localStorageQuotaExceeded = useAtomValue(localStorageQuotaExceededAtom);

  const onCollabDialogOpen = useCallback(
    () => setShareDialogState({ isOpen: true, type: "collaborationOnly" }),
    [setShareDialogState],
  );

  // ---------------------------------------------------------------------------
  // onExport — intercepts file save to wait for pending image loads
  // ---------------------------------------------------------------------------
  const onExport: Required<ExcalidrawProps>["onExport"] = useCallback(
    async function* () {
      let snapshot = FileStatusStore.getSnapshot();
      const { pending, total } = FileStatusStore.getPendingCount(
        snapshot.value,
      );
      if (pending === 0) {
        return;
      }

      // Yield initial progress
      yield {
        type: "progress",
        progress: (total - pending) / total,
        message: `Loading images (${total - pending}/${total})...`,
      };

      // Wait for all pending images to finish
      while (true) {
        snapshot = await FileStatusStore.pull(snapshot.version);
        const { pending: nowPending, total: nowTotal } =
          FileStatusStore.getPendingCount(snapshot.value);

        yield {
          type: "progress",
          progress: (nowTotal - nowPending) / nowTotal,
          message: `Loading images (${nowTotal - nowPending}/${nowTotal})...`,
        };

        if (nowPending === 0) {
          await new Promise((r) => setTimeout(r, 500));
          yield {
            type: "progress",
            message: `Preparing export...`,
          };
          return;
        }
      }
    },
    [],
  );

  // const onExport = () => {
  //   return new Promise((r) => setTimeout(r, 2500));
  //   // console.log("onExport");
  // };

  // browsers generally prevent infinite self-embedding, there are
  // cases where it still happens, and while we disallow self-embedding
  // by not whitelisting our own origin, this serves as an additional guard
  if (isSelfEmbedding) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          height: "100%",
        }}
      >
        <h1>I'm not a pretzel!</h1>
      </div>
    );
  }

  const ExcalidrawPlusCommand = {
    label: "Excalidraw+",
    category: DEFAULT_CATEGORIES.links,
    predicate: true,
    icon: <div style={{ width: 14 }}>{ExcalLogo}</div>,
    keywords: ["plus", "cloud", "server"],
    perform: () => {
      window.open(
        `${
          import.meta.env.VITE_APP_PLUS_LP
        }/plus?utm_source=excalidraw&utm_medium=app&utm_content=command_palette`,
        "_blank",
      );
    },
  };
  const ExcalidrawPlusAppCommand = {
    label: "Sign up",
    category: DEFAULT_CATEGORIES.links,
    predicate: true,
    icon: <div style={{ width: 14 }}>{ExcalLogo}</div>,
    keywords: [
      "excalidraw",
      "plus",
      "cloud",
      "server",
      "signin",
      "login",
      "signup",
    ],
    perform: () => {
      window.open(
        `${
          import.meta.env.VITE_APP_PLUS_APP
        }?utm_source=excalidraw&utm_medium=app&utm_content=command_palette`,
        "_blank",
      );
    },
  };

  return (
    <div
      ref={appRoot}
      style={{ height: "100%", position: "relative" }}
      className={clsx("excalidraw-app", {
        "is-collaborating": isCollaborating,
      })}
    >
      <div inert={projectLocked} style={{ height: "100%" }}>
        <Excalidraw
          interaction={projectLocked ? false : undefined}
          fontProviders={fontProviders}
          viewportStatusFrame={viewportStatusFrame}
          userToFollow={userToFollow}
          onChange={onChange}
          onBeforeSceneLoad={async (scene) => {
            const manager = appJotaiStore.get(projectManagerAtom);
            if (collabAPI?.isCollaborating()) {
              return;
            }
            if (!manager?.ready || manager.suspended || projectLocked) {
              return false;
            }
            await manager.openNative(scene);
            return false;
          }}
          onExport={onExport}
          sceneFileData={commentSceneFileData}
          initialData={initialStatePromiseRef.current.promise}
          isCollaborating={isCollaborating}
          onPointerUpdate={collabAPI?.onPointerUpdate}
          UIOptions={{
            canvasActions: {
              toggleTheme: true,
              export: {
                onExportToBackend,
                renderSaveFileOptions: () => <SceneFileCommentsOption />,
                renderCustomUI: excalidrawAPI
                  ? (elements, appState, files) => {
                      return (
                        <ExportToExcalidrawPlus
                          elements={elements}
                          appState={appState}
                          files={files}
                          name={excalidrawAPI.getName()}
                          onError={(error) => {
                            excalidrawAPI?.updateScene({
                              appState: {
                                errorMessage: error.message,
                              },
                            });
                          }}
                          onSuccess={() => {
                            excalidrawAPI.updateScene({
                              appState: { openDialog: null },
                            });
                          }}
                        />
                      );
                    }
                  : undefined,
              },
            },
          }}
          langCode={langCode}
          renderCustomStats={renderCustomStats}
          detectScroll={false}
          handleKeyboardGlobally={!projectLocked}
          autoFocus={true}
          theme={editorTheme}
          onThemeChange={setAppTheme}
          renderTopRightUI={(isMobile) => {
            if (isMobile || !collabAPI || !isCollabAvailable) {
              return null;
            }

            return (
              <div className="excalidraw-ui-top-right">
                {excalidrawAPI?.getEditorInterface().formFactor ===
                  "desktop" && (
                  <ExcalidrawPlusPromoBanner
                    isSignedIn={isExcalidrawPlusSignedUser}
                  />
                )}

                {collabError.message && (
                  <CollabError collabError={collabError} />
                )}
                <LiveCollaborationTrigger
                  isCollaborating={isCollaborating}
                  onSelect={() =>
                    setShareDialogState({ isOpen: true, type: "share" })
                  }
                  editorInterface={editorInterface}
                />
              </div>
            );
          }}
          onLinkOpen={(element, event) => {
            if (element.link && isElementLink(element.link)) {
              event.preventDefault();
              excalidrawAPI?.setViewport({
                target: element.link,
                fit: "scale-down",
                animation: true,
              });
            }
          }}
        >
          <AppMainMenu
            onCollabDialogOpen={onCollabDialogOpen}
            isCollaborating={isCollaborating}
            isCollabEnabled={isCollabAvailable}
            theme={appTheme}
            refresh={() => forceRefresh((prev) => !prev)}
          />
          <AppWelcomeScreen
            onCollabDialogOpen={onCollabDialogOpen}
            isCollabEnabled={isCollabAvailable}
          />
          <OverwriteConfirmDialog>
            <OverwriteConfirmDialog.Actions.ExportToImage />
            <OverwriteConfirmDialog.Actions.SaveToDisk />
            {excalidrawAPI && (
              <OverwriteConfirmDialog.Action
                title={t("overwriteConfirm.action.excalidrawPlus.title")}
                actionLabel={t("overwriteConfirm.action.excalidrawPlus.button")}
                onClick={() => {
                  exportToExcalidrawPlus(
                    excalidrawAPI.getSceneElements(),
                    excalidrawAPI.getAppState(),
                    excalidrawAPI.getFiles(),
                    excalidrawAPI.getName(),
                  );
                }}
              >
                {t("overwriteConfirm.action.excalidrawPlus.description")}
              </OverwriteConfirmDialog.Action>
            )}
          </OverwriteConfirmDialog>
          <AppFooter onChange={() => excalidrawAPI?.refresh()} />
          {excalidrawAPI && <AIComponents excalidrawAPI={excalidrawAPI} />}

          <TTDDialogTrigger />
          {isCollaborating && isOffline && (
            <div className="alertalert--warning">
              {t("alerts.collabOfflineWarning")}
            </div>
          )}
          {localStorageQuotaExceeded && (
            <div className="alert alert--danger">
              {t("alerts.localStorageQuotaExceeded")}
            </div>
          )}
          {latestShareableLink && (
            <ShareableLinkDialog
              link={latestShareableLink}
              onCloseRequest={() => setLatestShareableLink(null)}
              setErrorMessage={setErrorMessage}
            />
          )}
          {excalidrawAPI && !isCollabDisabled && (
            <Collab
              excalidrawAPI={excalidrawAPI}
              ownerWindow={appRoot.current?.ownerDocument.defaultView}
              onBeforeStartCollaboration={async () => {
                await appJotaiStore
                  .get(projectManagerAtom)
                  ?.enterCollaboration();
              }}
              onAfterStopCollaboration={async (keepRemoteState) => {
                await appJotaiStore
                  .get(projectManagerAtom)
                  ?.leaveCollaboration(keepRemoteState);
              }}
            />
          )}

          <ShareDialog
            collabAPI={collabAPI}
            onExportToBackend={async () => {
              if (excalidrawAPI) {
                try {
                  await onExportToBackend(
                    excalidrawAPI.getSceneElements(),
                    excalidrawAPI.getAppState(),
                    excalidrawAPI.getFiles(),
                  );
                } catch (error: any) {
                  setErrorMessage(error.message);
                }
              }
            }}
          />

          <AppSidebar />
          <AppFeatureOverlays />

          {errorMessage && (
            <ErrorDialog onClose={() => setErrorMessage("")}>
              {errorMessage}
            </ErrorDialog>
          )}

          <CommandPalette
            customCommandPaletteItems={[
              {
                get label() {
                  return t("presentation.startCommand");
                },
                category: DEFAULT_CATEGORIES.app,
                icon: presentationIcon,
                predicate: () => !!excalidrawAPI,
                keywords: [
                  "presentation",
                  "slides",
                  "start presentation",
                  "play",
                  "deck",
                  "frame",
                  "演示",
                  "幻灯片",
                ],
                perform: async () => {
                  await hydratePresentationConfig();
                  if (excalidrawAPI && !excalidrawAPI.isDestroyed) {
                    startPresentation(
                      excalidrawAPI,
                      undefined,
                      shouldAnimateViewport(),
                    );
                  }
                },
              },
              {
                get label() {
                  return t("presentation.newSlideCommand");
                },
                category: DEFAULT_CATEGORIES.app,
                icon: presentationIcon,
                predicate: () => !!excalidrawAPI,
                keywords: [
                  "slide",
                  "frame",
                  "presentation",
                  "16:9",
                  "new 16:9 slide frame",
                  "新建幻灯片",
                ],
                perform: async () => {
                  await hydratePresentationConfig();
                  if (excalidrawAPI && !excalidrawAPI.isDestroyed) {
                    createSlideFrame(
                      excalidrawAPI,
                      "16:9",
                      shouldAnimateViewport(),
                    );
                  }
                },
              },
              {
                get label() {
                  return t("comments.pinCommand");
                },
                category: DEFAULT_CATEGORIES.app,
                icon: messageCircleIcon,
                predicate: () => !!excalidrawAPI,
                keywords: [
                  "comment",
                  "review",
                  "pin",
                  "annotate",
                  "place comment pin",
                  "批注",
                  "评论",
                ],
                perform: () => {
                  if (!excalidrawAPI) {
                    return;
                  }
                  if (appJotaiStore.get(presentationSessionAtom).active) {
                    exitPresentation(
                      excalidrawAPI,
                      appRoot.current?.ownerDocument,
                    );
                  }
                  appJotaiStore.set(showCommentPinsAtom, true);
                  appJotaiStore.set(activeCommentIdAtom, null);
                  appJotaiStore.set(pendingDraftAnchorAtom, null);
                  appJotaiStore.set(isPlacingCommentAtom, true);
                },
              },
              {
                get label() {
                  return t("comments.togglePinsCommand");
                },
                category: DEFAULT_CATEGORIES.app,
                icon: messageCircleIcon,
                predicate: () => !!excalidrawAPI,
                keywords: [
                  "toggle comment pins",
                  "comment",
                  "pins",
                  "hide",
                  "show",
                  "批注",
                  "图钉",
                ],
                perform: () => {
                  if (excalidrawAPI) {
                    const visible = !appJotaiStore.get(showCommentPinsAtom);
                    appJotaiStore.set(showCommentPinsAtom, visible);
                    excalidrawAPI.setToast({
                      message: visible
                        ? t("comments.pinsShown")
                        : t("comments.pinsHidden"),
                      duration: 2000,
                    });
                  }
                },
              },
              {
                label: t("labels.liveCollaboration"),
                category: DEFAULT_CATEGORIES.app,
                predicate: isCollabAvailable,
                keywords: [
                  "team",
                  "multiplayer",
                  "share",
                  "public",
                  "session",
                  "invite",
                ],
                icon: usersIcon,
                perform: () => {
                  setShareDialogState({
                    isOpen: true,
                    type: "collaborationOnly",
                  });
                },
              },
              {
                label: t("roomDialog.button_stopSession"),
                category: DEFAULT_CATEGORIES.app,
                predicate: () => !!collabAPI?.isCollaborating(),
                keywords: [
                  "stop",
                  "session",
                  "end",
                  "leave",
                  "close",
                  "exit",
                  "collaboration",
                ],
                perform: async () => {
                  if (collabAPI) {
                    await collabAPI.stopCollaboration();
                    if (!collabAPI.isCollaborating()) {
                      setShareDialogState({ isOpen: false });
                    }
                  }
                },
              },
              {
                label: t("labels.share"),
                category: DEFAULT_CATEGORIES.app,
                predicate: isCollabAvailable,
                icon: share,
                keywords: [
                  "link",
                  "shareable",
                  "readonly",
                  "export",
                  "publish",
                  "snapshot",
                  "url",
                  "collaborate",
                  "invite",
                ],
                perform: async () => {
                  setShareDialogState({ isOpen: true, type: "share" });
                },
              },
              {
                label: "GitHub",
                icon: GithubIcon,
                category: DEFAULT_CATEGORIES.links,
                predicate: true,
                keywords: [
                  "issues",
                  "bugs",
                  "requests",
                  "report",
                  "features",
                  "social",
                  "community",
                ],
                perform: () => {
                  window.open(
                    "https://github.com/excalidraw/excalidraw",
                    "_blank",
                    "noopener noreferrer",
                  );
                },
              },
              {
                label: t("labels.followUs"),
                icon: XBrandIcon,
                category: DEFAULT_CATEGORIES.links,
                predicate: true,
                keywords: ["twitter", "contact", "social", "community"],
                perform: () => {
                  window.open(
                    "https://x.com/excalidraw",
                    "_blank",
                    "noopener noreferrer",
                  );
                },
              },
              {
                label: t("labels.discordChat"),
                category: DEFAULT_CATEGORIES.links,
                predicate: true,
                icon: DiscordIcon,
                keywords: [
                  "chat",
                  "talk",
                  "contact",
                  "bugs",
                  "requests",
                  "report",
                  "feedback",
                  "suggestions",
                  "social",
                  "community",
                ],
                perform: () => {
                  window.open(
                    "https://discord.gg/UexuTaE",
                    "_blank",
                    "noopener noreferrer",
                  );
                },
              },
              {
                label: "YouTube",
                icon: youtubeIcon,
                category: DEFAULT_CATEGORIES.links,
                predicate: true,
                keywords: [
                  "features",
                  "tutorials",
                  "howto",
                  "help",
                  "community",
                ],
                perform: () => {
                  window.open(
                    "https://youtube.com/@excalidraw",
                    "_blank",
                    "noopener noreferrer",
                  );
                },
              },
              ...(isExcalidrawPlusSignedUser
                ? [
                    {
                      ...ExcalidrawPlusAppCommand,
                      label: "Sign in / Go to Excalidraw+",
                    },
                  ]
                : [ExcalidrawPlusCommand, ExcalidrawPlusAppCommand]),

              {
                label: t("overwriteConfirm.action.excalidrawPlus.button"),
                category: DEFAULT_CATEGORIES.export,
                icon: exportToPlus,
                predicate: true,
                keywords: ["plus", "export", "save", "backup"],
                perform: () => {
                  if (excalidrawAPI) {
                    exportToExcalidrawPlus(
                      excalidrawAPI.getSceneElements(),
                      excalidrawAPI.getAppState(),
                      excalidrawAPI.getFiles(),
                      excalidrawAPI.getName(),
                    );
                  }
                },
              },
              {
                label: t("labels.installPWA"),
                category: DEFAULT_CATEGORIES.app,
                predicate: () => !!pwaEvent,
                perform: () => {
                  if (pwaEvent) {
                    pwaEvent.prompt();
                    pwaEvent.userChoice.then(() => {
                      // event cannot be reused, but we'll hopefully
                      // grab new one as the event should be fired again
                      pwaEvent = null;
                    });
                  }
                },
              },
            ]}
          />
          {isVisualDebuggerEnabled() && excalidrawAPI && (
            <DebugCanvas
              appState={excalidrawAPI.getAppState()}
              scale={window.devicePixelRatio}
              ref={debugCanvasRef}
            />
          )}
        </Excalidraw>
      </div>
      {projectLocked && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeContent: "center",
            gap: "1rem",
            padding: "2rem",
            background: `var(--color-surface-high, ${
              editorTheme === "dark" ? "#232329" : "#ffffff"
            })`,
            color: `var(--color-on-surface, ${
              editorTheme === "dark" ? "#f1f0ff" : "#1b1b1f"
            })`,
            zIndex: 10,
          }}
        >
          {initializationError ? (
            <>
              <div role="alert">
                Could not open your saved project. {initializationError}
              </div>
              <button
                type="button"
                onClick={() =>
                  appRoot.current?.ownerDocument.defaultView?.location.reload()
                }
              >
                Retry
              </button>
            </>
          ) : (
            <div role="status">Opening project…</div>
          )}
        </div>
      )}
    </div>
  );
};

const ExcalidrawApp = () => {
  const isCloudExportWindow =
    window.location.pathname === APP_ROUTES.excalidrawPlusExport;
  if (isCloudExportWindow) {
    return <ExcalidrawPlusIframeExport />;
  }

  return (
    <TopErrorBoundary>
      <Provider store={appJotaiStore}>
        <ExcalidrawAPIProvider>
          <ExcalidrawWrapper />
        </ExcalidrawAPIProvider>
      </Provider>
    </TopErrorBoundary>
  );
};

export default ExcalidrawApp;
