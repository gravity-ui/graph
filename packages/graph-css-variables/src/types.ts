import type {
  LayerProps,
  TComponentState,
  TGraphColorsPatch,
  TGraphConstantsPatch,
  TGraphSettingsPatch,
} from "@gravity-ui/graph";

/**
 * Describes a change to a CSS variable
 */
export interface CSSVariableChange {
  /** The CSS variable name (e.g., '--graph-block-background') */
  name: string;
  /** The new value of the CSS variable */
  value: string;
  /** The previous value of the CSS variable (if any) */
  oldValue?: string;
}

/**
 * Props for CSSVariablesLayer
 */
export interface CSSVariablesLayerProps extends LayerProps {
  /** CSS class name to apply to the container div */
  containerClass: string;
  /** Optional callback for CSS variable changes */
  onChange?: (changes: CSSVariableChange[]) => void;
  /** Whether to enable debug logging */
  debug?: boolean;
}

/**
 * State for CSSVariablesLayer
 */
export interface CSSVariablesLayerState extends TComponentState {
  /** Whether the layer is actively observing changes */
  isObserving: boolean;
  /** Accumulated CSS input overrides for Graph.setColors, not resolved graph state. */
  colors: TGraphColorsPatch;
  /** Accumulated CSS input overrides for Graph.setConstants, not resolved graph state. */
  constants: TGraphConstantsPatch;
  /** Accumulated CSS input overrides for Graph.updateSettings. */
  settings: TGraphSettingsPatch;
}

/**
 * Supported value types for CSS variables
 */
export enum CSSVariableType {
  COLOR = "color",
  FLOAT = "float",
  INT = "int",
  STRING = "string",
  BOOLEAN = "boolean",
}

/**
 * Type converter functions for CSS variable values
 */
export const CSS_VALUE_CONVERTERS = {
  [CSSVariableType.COLOR]: (value: string): string => value.trim(),
  [CSSVariableType.FLOAT]: (value: string): number => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  },
  [CSSVariableType.INT]: (value: string): number => {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  },
  [CSSVariableType.STRING]: (value: string): string => value.trim(),
  [CSSVariableType.BOOLEAN]: (value: string): boolean => {
    const trimmed = value.trim().toLowerCase();
    return trimmed === "true" || trimmed === "1" || trimmed === "yes";
  },
} as const;

/**
 * Mapping configuration for CSS variables to graph properties
 */
export interface CSSVariableMapping {
  /** CSS variable name */
  cssVariable: string;
  /** Path in the mapped colors, constants or settings patch (e.g., 'camera.wheel.panSpeed') */
  graphPath: string;
  /** Type converter for the CSS variable value */
  typeConverter: CSSVariableType;
}

/**
 * Collection of all supported CSS variable mappings
 */
export type CSSVariableMappings = CSSVariableMapping[];
