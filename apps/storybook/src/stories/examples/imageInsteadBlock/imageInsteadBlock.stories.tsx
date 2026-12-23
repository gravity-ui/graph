import React, { useEffect, useRef, useState } from "react";

import { Graph, TGraphConfig, layerConfig } from "@gravity-ui/graph";
import { ThemeProvider } from "@gravity-ui/uikit";
import type { Meta, StoryFn } from "@storybook/react-webpack5";

import { generatePrettyBlocks } from "../../configurations/generatePretty";
import { GraphComponentStory } from "../../main/GraphEditor";

import { EBlockStatus, SpecificBlockIs, SpecificBlockView, StatusLayer } from "./statusLayer";

import "@gravity-ui/uikit/styles/styles.css";

const GraphApp = () => {
  const graphRef = useRef<Graph | undefined>(undefined);

  const [config, setConfig] = useState<TGraphConfig | undefined>();

  useEffect(() => {
    const newConfig = generatePrettyBlocks({ layersCount: 10, connectionsPerLayer: 100, dashedLine: true });
    newConfig.settings = {
      ...newConfig.settings,
      blockComponents: { [SpecificBlockIs]: SpecificBlockView },
    };

    const statuses = Object.values(EBlockStatus);
    const blocks = newConfig.blocks.map((block) => ({
      ...block,
      is: SpecificBlockIs,
      meta: { status: statuses[Math.floor(Math.random() * statuses.length)] },
    }));
    setConfig({ ...newConfig, blocks, layers: [layerConfig(StatusLayer, {})] });
  }, []);

  if (!config) return null;

  return (
    <ThemeProvider theme={"light"}>
      <GraphComponentStory graphRef={graphRef} config={config} />
    </ThemeProvider>
  );
};

const meta: Meta = {
  title: "Examples/ImageInsteadBlock",
  component: GraphApp,
};

export default meta;

export const Default: StoryFn = () => <GraphApp />;
