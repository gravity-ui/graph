import React from "react";

import { Graph } from "@gravity-ui/graph";
import { useSignal } from "@gravity-ui/graph-react";
import { MagnifierMinus, MagnifierPlus, SquareDashed } from "@gravity-ui/icons";
import { Button, Flex, Icon, Tooltip } from "@gravity-ui/uikit";

export function Toolbox({ className, graph }: { className: string; graph: Graph }) {
  const scale = useSignal(graph.$camera).scale;
  const { scaleMin, scaleMax } = useSignal(graph.rootStore.settings.$settings).camera;
  return (
    <Flex grow={1} justifyContent="center" className={className} direction="column">
      <Tooltip content="Zoom in" placement="right">
        <Button
          size="l"
          view="raised"
          onClick={() => {
            graph.zoom({ scale: graph.cameraService.getCameraScale() + 0.08 });
          }}
          disabled={scale >= scaleMax}
        >
          <Icon data={MagnifierPlus} />
        </Button>
      </Tooltip>
      <Tooltip content="Fit to viewport" placement="right">
        <Button
          size="l"
          view="raised"
          onClick={() => {
            graph.zoomTo("center");
          }}
        >
          <Icon data={SquareDashed} />
        </Button>
      </Tooltip>
      <Tooltip content="Zoom out" placement="right">
        <Button
          size="l"
          view="raised"
          onClick={() => {
            graph.zoom({ scale: graph.cameraService.getCameraScale() - 0.08 });
          }}
          disabled={scale <= scaleMin}
        >
          <Icon data={MagnifierMinus} />
        </Button>
      </Tooltip>
    </Flex>
  );
}
