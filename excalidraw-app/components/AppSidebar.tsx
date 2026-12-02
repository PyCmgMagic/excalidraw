import { DefaultSidebar, Sidebar } from "@excalidraw/excalidraw";
import {
  messageCircleIcon,
  presentationIcon,
} from "@excalidraw/excalidraw/components/icons";

import { CommentsSidebar } from "../comments/CommentsSidebar";
import { PresentationSidebar } from "../presentation/PresentationSidebar";

import "./AppSidebar.scss";

export const AppSidebar = () => (
  <DefaultSidebar>
    <DefaultSidebar.TabTriggers>
      <Sidebar.TabTrigger
        tab="comments"
        title="Canvas comments"
        aria-label="Canvas comments"
      >
        {messageCircleIcon}
      </Sidebar.TabTrigger>
      <Sidebar.TabTrigger
        tab="presentation"
        title="Presentation slides"
        aria-label="Presentation slides"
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
