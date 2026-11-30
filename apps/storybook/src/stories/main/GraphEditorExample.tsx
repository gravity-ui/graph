import React, { useEffect, useRef } from "react";

import { ECanDrag, Graph, TGraphConfig, TGraphSettingsPatch, TStyleRule } from "@gravity-ui/graph";
import { ThemeProvider } from "@gravity-ui/uikit";
import type { Meta } from "@storybook/react-webpack5";

import { GraphComponentStory, TGraphComponentProps } from "./GraphEditor";

export const GraphApp = ({
  config,
  constants,
  rules,
  canDrag,
  cameraNavigation,
  ...settings
}: {
  config: TGraphConfig;
  constants?: TGraphComponentProps["constants"];
  /** Style rules of the story's custom blocks, registered on the graph's scene while the story is mounted. */
  rules?: readonly TStyleRule[];
  cameraNavigation?: boolean;
} & TGraphSettingsPatch) => {
  const graphRef = useRef<Graph | undefined>(undefined);

  useEffect(() => graphRef.current?.scene.styles.add(rules ?? []), [rules]);

  useEffect(() => {
    const graph = graphRef.current;
    if (canDrag !== undefined && graph) {
      graph.updateSettings({ canDrag });
      return () => graph.resetSettings(["canDrag"]);
    }
    return undefined;
  }, [canDrag]);

  useEffect(() => {
    if (graphRef.current) {
      graphRef.current.updateSettings({
        ...settings,
        camera: { ...settings.camera, navigation: cameraNavigation ?? settings.camera?.navigation },
      });
    }
  }, [settings, cameraNavigation]);

  return (
    <ThemeProvider theme={"light"}>
      <GraphComponentStory graphRef={graphRef} config={config} constants={constants} />
    </ThemeProvider>
  );
};

export const graphEditorMeta: Meta<typeof GraphApp> = {
  component: GraphApp,
  parameters: {
    layout: "fullscreen",
  },
  argTypes: {
    cameraNavigation: {
      name: "camera.navigation",
      control: "boolean",
      description: "Enable built-in camera pan and zoom gestures",
    },
    canDrag: {
      control: "select",
      options: [ECanDrag.ALL, ECanDrag.ONLY_SELECTED, ECanDrag.NONE],
      description: "Override the pointer-specific drag rules for all pointers",
    },
    showConnectionArrows: {
      control: "boolean",
      description: "Show connection arrow",
    },
    useBezierConnections: {
      control: "boolean",
      description: "use bezier connections. May be slow for giant graphs",
    },
    showConnectionLabels: {
      control: "boolean",
      description: "Render connection's label",
    },
    viewportCulling: {
      control: "boolean",
      description: "Cull canvas components by the viewport; off walks every component without viewport culling",
    },
  },
  args: {
    cameraNavigation: true,
    useBezierConnections: true,
    showConnectionLabels: false,
    scaleFontSize: 1,
    showConnectionArrows: true,
    viewportCulling: true,
  },
};
