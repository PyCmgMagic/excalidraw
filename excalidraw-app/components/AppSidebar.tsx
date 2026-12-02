import { DefaultSidebar, Sidebar } from "@excalidraw/excalidraw";
import { useI18n } from "@excalidraw/excalidraw/i18n";
import {
  messageCircleIcon,
  presentationIcon,
  saveAs,
} from "@excalidraw/excalidraw/components/icons";

import { CommentsSidebar } from "../comments/CommentsSidebar";
import { PresentationSidebar } from "../presentation/PresentationSidebar";
import { ProjectsSidebar } from "../projects/ProjectsSidebar";

import "./AppSidebar.scss";

export const AppSidebar = () => {
  const { t } = useI18n();
  return (
    <DefaultSidebar>
      <DefaultSidebar.TabTriggers>
        <Sidebar.TabTrigger
          tab="projects"
          title={t("localProjects.title")}
          aria-label={t("localProjects.title")}
        >
          {saveAs}
        </Sidebar.TabTrigger>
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
      <Sidebar.Tab tab="projects" className="app-sidebar-tab">
        <ProjectsSidebar />
      </Sidebar.Tab>
      <Sidebar.Tab tab="comments" className="app-sidebar-tab">
        <CommentsSidebar />
      </Sidebar.Tab>
      <Sidebar.Tab tab="presentation" className="app-sidebar-tab">
        <PresentationSidebar />
      </Sidebar.Tab>
    </DefaultSidebar>
  );
};
