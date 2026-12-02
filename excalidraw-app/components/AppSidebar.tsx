import { DefaultSidebar, Sidebar } from "@excalidraw/excalidraw";
import {
  messageCircleIcon,
  presentationIcon,
} from "@excalidraw/excalidraw/components/icons";

import { useI18n } from "@excalidraw/excalidraw/i18n";

import { CommentsSidebar } from "../comments/CommentsSidebar";
import { PresentationSidebar } from "../presentation/PresentationSidebar";

import "./AppSidebar.scss";

export const AppSidebar = () => {
  const { t } = useI18n();
  return (
    <DefaultSidebar>
      <DefaultSidebar.TabTriggers>
        <Sidebar.TabTrigger
          tab="comments"
          title={t("comments.tabLabel")}
          aria-label={t("comments.tabLabel")}
        >
          {messageCircleIcon}
        </Sidebar.TabTrigger>
        <Sidebar.TabTrigger
          tab="presentation"
          title={t("presentation.tabLabel")}
          aria-label={t("presentation.tabLabel")}
        >
          {presentationIcon}
        </Sidebar.TabTrigger>
      </DefaultSidebar.TabTriggers>
      <Sidebar.Tab tab="comments" className="app-sidebar-tab">
        <CommentsSidebar />
      </Sidebar.Tab>
      <Sidebar.Tab tab="presentation" className="app-sidebar-tab">
        <PresentationSidebar />
      </Sidebar.Tab>
    </DefaultSidebar>
  );
};
