import { ECameraScaleLevel, Graph } from "@gravity-ui/graph";

import { ReactLayer } from "../ReactLayer";

describe("ReactLayer", () => {
  let graph: Graph;
  let camera: Graph["cameraService"];
  let rootElement: HTMLDivElement;

  // Constants for default classes
  const DEFAULT_LAYER_CLASSES = [
    "layer",
    "layer-html",
    "graph-react-layer",
    "no-user-select",
    "no-pointer-events",
    "layer-with-camera",
  ];

  beforeEach(() => {
    graph = new Graph({});
    camera = graph.cameraService;
    rootElement = document.createElement("div");
    document.body.appendChild(rootElement);
  });

  afterEach(() => {
    document.body.removeChild(rootElement);
  });

  // Helper function to create ReactLayer with default props
  const createLayer = (blockListClassName?: string) => {
    return new ReactLayer({
      graph,
      camera,
      root: rootElement,
      blockListClassName,
    });
  };

  // Helper function to create ReactLayer without root (unattached)
  const createUnattachedLayer = (blockListClassName?: string) => {
    return new ReactLayer({
      graph,
      camera,
      root: undefined,
      blockListClassName,
    });
  };

  /** One graph frame of the scene: its end switches the HTML layer (the frame-end listeners run). */
  const frame = (): void => graph.scene.update();

  const readHTMLElement = (layer: ReactLayer): HTMLElement => {
    const element = layer.getHTML();
    if (!element) throw new Error("React layer HTML was not created");
    return element;
  };

  // Helper function to get HTML element safely
  const getHTMLElement = (layer: ReactLayer): HTMLElement => {
    layer.attachLayer(rootElement);
    const htmlElement = readHTMLElement(layer);
    expect(htmlElement).toBeTruthy();
    return htmlElement;
  };

  // Helper function to check if element has only default classes
  const getExpectedLayerClasses = (layer: ReactLayer): string[] => {
    const expectedClasses = [...DEFAULT_LAYER_CLASSES];
    if (!layer.isHtmlActive()) {
      expectedClasses.push("layer-hidden");
    }
    return expectedClasses;
  };

  const hasOnlyDefaultClasses = (element: HTMLElement, layer: ReactLayer): boolean => {
    const expectedClasses = getExpectedLayerClasses(layer);
    return (
      expectedClasses.every((cls) => element.classList.contains(cls)) &&
      element.classList.length === expectedClasses.length
    );
  };

  describe("initialization", () => {
    it("should create layer with default HTML classes", () => {
      const layer = createLayer();
      const htmlElement = getHTMLElement(layer);

      const expectedClasses = getExpectedLayerClasses(layer);
      expectedClasses.forEach((className) => {
        expect(htmlElement.classList.contains(className)).toBe(true);
      });
    });

    it("should handle layer creation without attachment", () => {
      const layer = createUnattachedLayer("test-class");
      const htmlElement = readHTMLElement(layer);

      expect(htmlElement).toBeTruthy();
      expect(htmlElement.parentNode).toBeNull(); // Not attached to DOM

      // blockListClassName is not applied until attachLayer is called (which calls afterInit)
      expect(htmlElement.classList.contains("test-class")).toBe(false);
      expect(hasOnlyDefaultClasses(htmlElement, layer)).toBe(true);
    });

    it("should initialize with correct z-index", () => {
      const layer = createLayer();
      const htmlElement = getHTMLElement(layer);

      expect(htmlElement.style.zIndex).toBe("3");
    });
  });

  describe("blockListClassName", () => {
    it("should apply blockListClassName to HTML element", () => {
      const className = "test-class";
      const layer = createLayer(className);
      const htmlElement = getHTMLElement(layer);

      expect(htmlElement.classList.contains(className)).toBe(true);
    });

    it("should update blockListClassName when props change", () => {
      const initialClassName = "initial-class";
      const newClassName = "new-class";

      const layer = createLayer(initialClassName);
      const htmlElement = getHTMLElement(layer);

      // Check initial class
      expect(htmlElement.classList.contains(initialClassName)).toBe(true);

      // Update props and force iterate to trigger propsChanged
      layer.setProps({ blockListClassName: newClassName });
      layer.iterate();

      // Check that old class is removed and new class is added
      expect(htmlElement.classList.contains(initialClassName)).toBe(false);
      expect(htmlElement.classList.contains(newClassName)).toBe(true);
    });

    it("should handle undefined blockListClassName", () => {
      const layer = createLayer(undefined);
      const htmlElement = getHTMLElement(layer);

      expect(hasOnlyDefaultClasses(htmlElement, layer)).toBe(true);
    });

    it("should remove class when changed to undefined", () => {
      const className = "test-class";
      const layer = createLayer(className);
      const htmlElement = getHTMLElement(layer);

      // Check initial class
      expect(htmlElement.classList.contains(className)).toBe(true);

      // Update to undefined and force iterate to trigger propsChanged
      layer.setProps({ blockListClassName: undefined });
      layer.iterate();

      // Check that class is removed
      expect(htmlElement.classList.contains(className)).toBe(false);
    });

    it("should not affect other default classes", () => {
      const className = "test-class";
      const layer = createLayer(className);
      const htmlElement = getHTMLElement(layer);

      // Check that default classes are preserved
      DEFAULT_LAYER_CLASSES.forEach((defaultClass) => {
        expect(htmlElement.classList.contains(defaultClass)).toBe(true);
      });
      expect(htmlElement.classList.contains(className)).toBe(true);
    });

    it("should handle multiple classes in a string", () => {
      const multipleClasses = "class1 class2 class3";
      const layer = createLayer(multipleClasses);
      const htmlElement = getHTMLElement(layer);

      // Check that all classes are applied
      expect(htmlElement.classList.contains("class1")).toBe(true);
      expect(htmlElement.classList.contains("class2")).toBe(true);
      expect(htmlElement.classList.contains("class3")).toBe(true);
    });

    it("should update multiple classes correctly", () => {
      const initialClasses = "initial1 initial2";
      const newClasses = "new1 new2 new3";

      const layer = createLayer(initialClasses);
      const htmlElement = getHTMLElement(layer);

      // Check initial classes
      expect(htmlElement.classList.contains("initial1")).toBe(true);
      expect(htmlElement.classList.contains("initial2")).toBe(true);

      // Update props and force iterate
      layer.setProps({ blockListClassName: newClasses });
      layer.iterate();

      // Check that old classes are removed and new classes are added
      expect(htmlElement.classList.contains("initial1")).toBe(false);
      expect(htmlElement.classList.contains("initial2")).toBe(false);
      expect(htmlElement.classList.contains("new1")).toBe(true);
      expect(htmlElement.classList.contains("new2")).toBe(true);
      expect(htmlElement.classList.contains("new3")).toBe(true);
    });

    it("should handle empty and whitespace strings", () => {
      const emptyClasses = "   ";
      const layer = createLayer(emptyClasses);
      const htmlElement = getHTMLElement(layer);

      // Should only have default classes
      expect(hasOnlyDefaultClasses(htmlElement, layer)).toBe(true);
    });

    it("should remove multiple classes when changed to undefined", () => {
      const multipleClasses = "class1 class2 class3";
      const layer = createLayer(multipleClasses);
      const htmlElement = getHTMLElement(layer);

      // Check initial classes
      expect(htmlElement.classList.contains("class1")).toBe(true);
      expect(htmlElement.classList.contains("class2")).toBe(true);
      expect(htmlElement.classList.contains("class3")).toBe(true);

      // Update to undefined
      layer.setProps({ blockListClassName: undefined });
      layer.iterate();

      // Check that all classes are removed
      expect(htmlElement.classList.contains("class1")).toBe(false);
      expect(htmlElement.classList.contains("class2")).toBe(false);
      expect(htmlElement.classList.contains("class3")).toBe(false);
    });

    it("should not cause unnecessary DOM operations when setting same class", () => {
      const className = "test-class";
      const layer = createLayer(className);
      const htmlElement = getHTMLElement(layer);

      const addSpy = jest.spyOn(htmlElement.classList, "add");
      const removeSpy = jest.spyOn(htmlElement.classList, "remove");

      // Set same class
      layer.setProps({ blockListClassName: className });
      layer.iterate();

      // Should not add or remove classes
      expect(addSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();

      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });

  describe("renderPortal", () => {
    it("should return null when HTML element is forcibly removed", () => {
      const layer = createUnattachedLayer();
      const renderBlock = jest.fn();

      // Mock getHTML to return undefined
      jest.spyOn(layer, "getHTML").mockReturnValue(undefined);

      const portal = layer.renderPortal(renderBlock);
      expect(portal).toBeNull();
    });

    it("should create portal even when layer is not attached", () => {
      const layer = createUnattachedLayer();
      const renderBlock = jest.fn();

      const portal = layer.renderPortal(renderBlock);
      expect(portal).toBeTruthy();
      expect(portal).toHaveProperty("$$typeof"); // React Portal symbol
      expect(portal).toHaveProperty("key", "graph-blocks-list");
    });

    it("should create portal when HTML element is available", () => {
      const layer = createLayer();
      const _htmlElement = getHTMLElement(layer);

      const renderBlock = jest.fn();
      const portal = layer.renderPortal(renderBlock);

      expect(portal).toBeTruthy();
      expect(portal).toHaveProperty("$$typeof"); // React Portal symbol
      expect(portal).toHaveProperty("containerInfo", _htmlElement);
      expect(portal).toHaveProperty("key", "graph-blocks-list");
    });

    it("should pass correct props to BlocksList", () => {
      const layer = createLayer();
      const _htmlElement = getHTMLElement(layer);

      const renderBlock = jest.fn();
      const portal = layer.renderPortal(renderBlock);

      expect(portal).toBeTruthy();
      expect(portal).toHaveProperty("containerInfo", _htmlElement);
      expect(portal).toHaveProperty("key", "graph-blocks-list");
      // Check that children is a React element (BlocksList)
      if (!portal) throw new Error("Expected a portal for an attached HTML layer");
      expect(portal.children).toBeTruthy();
    });
  });

  describe("error handling", () => {
    it("should handle applyBlockListClassName when HTML element is null", () => {
      const layer = createLayer("test-class");

      // Call applyBlockListClassName before attachLayer
      expect(() => {
        layer.attachLayer(rootElement);
      }).not.toThrow();
    });

    it("should handle props changes gracefully", () => {
      const layer = createLayer("initial-class");
      const _htmlElement = getHTMLElement(layer);

      // Test multiple rapid changes
      expect(() => {
        layer.setProps({ blockListClassName: "class1" });
        layer.iterate();
        layer.setProps({ blockListClassName: "class2" });
        layer.iterate();
        layer.setProps({ blockListClassName: undefined });
        layer.iterate();
      }).not.toThrow();
    });
  });

  describe("lifecycle", () => {
    it("resumes the current size and pixel grid once after a camera move during detachment", () => {
      const layer = graph.addLayer(ReactLayer, {});
      const html = readHTMLElement(layer);
      const resize = jest.spyOn(layer, "updateSize");
      const ratio = jest.spyOn(graph.layers, "getDPR");
      graph.attach(rootElement);
      graph.start();
      const size = (width: number, dpr: number) => {
        Object.defineProperty(rootElement, "clientWidth", { configurable: true, value: width });
        ratio.mockReturnValue(dpr);
        graph.layers.updateSize();
      };
      size(800, 1);
      camera.set({ x: 10.4, y: 30.4, scale: 1 });
      graph.scheduler.performUpdate();
      expect(html.style.transform).toBe("matrix(1, 0, 0, 1, 10, 30)");
      graph.detachLayer(layer);
      expect(html.isConnected).toBe(false);
      expect(html.classList.contains("layer-with-camera-moving")).toBe(false);
      resize.mockClear();
      size(900, 2);
      camera.set({ x: 18.4, y: 26.4 });
      graph.scheduler.performUpdate();
      expect(resize).not.toHaveBeenCalled();
      expect(html.style.transform).toBe("matrix(1, 0, 0, 1, 10, 30)");
      graph.attachLayer(layer);
      graph.scheduler.performUpdate();
      expect(readHTMLElement(layer)).toBe(html);
      expect(html.style.transform).toBe("matrix(1, 0, 0, 1, 18.5, 26.5)");
      expect(rootElement.querySelectorAll(".graph-react-layer")).toHaveLength(1);
      resize.mockClear();
      size(1000, 1);
      graph.scheduler.performUpdate();
      expect(resize).toHaveBeenCalledTimes(1);
      expect(html.style.transform).toBe("matrix(1, 0, 0, 1, 18, 26)");
      graph.removeLayer(layer);
      resize.mockClear();
      size(1200, 2);
      graph.scheduler.performUpdate();
      expect(resize).not.toHaveBeenCalled();
      expect(html.isConnected).toBe(false);
      graph.unmount();
    });

    it("should apply blockListClassName when attachLayer is called", () => {
      const className = "test-class";
      const layer = createUnattachedLayer(className);

      // Before attachment - HTML element exists but blockListClassName is not applied
      // because afterInit() hasn't been called yet
      const htmlElementBefore = readHTMLElement(layer);
      expect(htmlElementBefore).toBeTruthy();
      expect(htmlElementBefore.parentNode).toBeNull();
      expect(htmlElementBefore.classList.contains(className)).toBe(false);

      // After attachLayer - HTML element should be in DOM and have the class
      // because attachLayer calls afterInit() which applies blockListClassName
      layer.attachLayer(rootElement);
      const htmlElementAfter = readHTMLElement(layer);
      expect(htmlElementAfter.classList.contains(className)).toBe(true);
      expect(htmlElementAfter.parentNode).toBe(rootElement);
    });

    it("should handle detach and reattach correctly", () => {
      const className = "test-class";
      const layer = createUnattachedLayer(className);

      // First attachment
      layer.attachLayer(rootElement);
      let htmlElement = readHTMLElement(layer);
      expect(htmlElement.classList.contains(className)).toBe(true);

      // Detach
      layer.detachLayer();

      // Reattach
      const newRoot = document.createElement("div");
      document.body.appendChild(newRoot);

      layer.attachLayer(newRoot);
      htmlElement = readHTMLElement(layer);
      expect(htmlElement.classList.contains(className)).toBe(true);

      // Cleanup
      document.body.removeChild(newRoot);
    });
  });

  describe("activationScale", () => {
    it("should hide HTML layer when camera scale is below activationScale", () => {
      const layer = createLayer();
      const htmlElement = getHTMLElement(layer);
      const activationScale = graph.graphConstants.block.SCALES[2];
      const minScale = graph.rootStore.settings.getConfigFlag("camera").scaleMin;
      const belowScale = Math.max(activationScale - 0.05, minScale);

      camera.set({ scale: belowScale });
      frame();

      expect(layer.isHtmlActive()).toBe(false);
      expect(htmlElement.classList.contains("layer-hidden")).toBe(true);
    });

    it("should toggle visibility when camera scale crosses activationScale", () => {
      const layer = createLayer();
      const htmlElement = getHTMLElement(layer);
      const activationScale = graph.graphConstants.block.SCALES[2];
      const minScale = graph.rootStore.settings.getConfigFlag("camera").scaleMin;
      const maxScale = graph.rootStore.settings.getConfigFlag("camera").scaleMax;
      const belowScale = Math.max(activationScale - 0.05, minScale);
      const aboveScale = Math.min(activationScale + 0.05, maxScale);

      camera.set({ scale: belowScale });
      frame();
      expect(layer.isHtmlActive()).toBe(false);
      expect(htmlElement.classList.contains("layer-hidden")).toBe(true);

      camera.set({ scale: aboveScale });
      // The switch waits for the graph frame's end.
      expect(layer.isHtmlActive()).toBe(false);
      frame();
      expect(layer.isHtmlActive()).toBe(true);
      expect(htmlElement.classList.contains("layer-hidden")).toBe(false);
    });
  });

  describe("scene level", () => {
    const detailedFrom = (threshold: number) => (_graph: Graph, scale: number) =>
      scale >= threshold ? ECameraScaleLevel.Detailed : ECameraScaleLevel.Schematic;

    it("shows the HTML and its transform for the drawn level when a frame-end listener starts another zoom", () => {
      camera.set({ scale: 0.6, x: 12 });
      const stop = graph.scene.onFrameEnd(() => camera.set({ scale: 0.6, x: 30 }));
      const layer = createLayer();
      const html = getHTMLElement(layer);
      camera.set({ scale: 0.8, x: 24 });
      frame();
      expect(layer.isHtmlActive()).toBe(true);
      expect(html.style.transform).toBe("matrix(0.8, 0, 0, 0.8, 24, 0)");
      stop();
      frame();
      expect(layer.isHtmlActive()).toBe(false);
      layer.detachLayer();
    });

    it("switches HTML when the level strategy changes at a fixed scale and when zoom crosses its new threshold", () => {
      const layer = createLayer();
      const htmlElement = getHTMLElement(layer);
      camera.set({ scale: 0.55 });
      frame();
      expect(layer.isHtmlActive()).toBe(false);

      graph.updateSettings({ getCameraBlockScaleLevel: detailedFrom(0.5) });
      frame();

      expect(layer.isHtmlActive()).toBe(true);
      expect(htmlElement.classList.contains("layer-hidden")).toBe(false);
      camera.set({ scale: 0.45 });
      frame();
      expect(layer.isHtmlActive()).toBe(false);
    });

    it("switches once per frame end after a detach and re-attach", () => {
      const layer = createLayer();
      getHTMLElement(layer);
      layer.detachLayer();
      layer.attachLayer(rootElement);
      const switches = jest.spyOn(layer as unknown as { setHtmlActive(active: boolean): void }, "setHtmlActive");
      camera.set({ scale: 1 });
      frame();
      expect(layer.isHtmlActive()).toBe(true);
      // One frame-end listener: the one of the first attachment went with the detach.
      expect(switches).toHaveBeenCalledTimes(1);
      camera.set({ scale: 0.1 });
      frame();
      expect(layer.isHtmlActive()).toBe(false);
      expect(switches).toHaveBeenCalledTimes(2);
      switches.mockRestore();
    });
  });

  describe("integration", () => {
    it("should work with React StrictMode", () => {
      // Test that the layer works correctly when React.StrictMode causes double rendering
      const layer = createLayer("test-class");
      const htmlElement = getHTMLElement(layer);

      // Simulate double initialization that might happen in StrictMode
      layer.attachLayer(rootElement);
      layer.attachLayer(rootElement);

      expect(htmlElement.classList.contains("test-class")).toBe(true);
      // Should not have duplicate classes
      const testClassCount = Array.from(htmlElement.classList).filter((cls) => cls === "test-class").length;
      expect(testClassCount).toBe(1);
    });

    it("should handle camera transformations", () => {
      const layer = createLayer("test-class");
      const htmlElement = getHTMLElement(layer);

      // Check that camera transformation class is applied
      expect(htmlElement.classList.contains("layer-with-camera")).toBe(true);
    });
  });
});
