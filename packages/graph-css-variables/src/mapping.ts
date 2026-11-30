import type {
  TGraphColors,
  TGraphColorsPatch,
  TGraphConstants,
  TGraphConstantsPatch,
  TGraphSettingsConfig,
  TGraphSettingsPatch,
} from "@gravity-ui/graph";
import get from "lodash/get";
import set from "lodash/set";

import { COLOR_MAPPINGS, CONSTANT_MAPPINGS, SETTINGS_MAPPINGS, SUPPORTED_CSS_VARIABLES } from "./constants";
import type { CSSVariableChange, CSSVariableMappings } from "./types";
import { CSS_VALUE_CONVERTERS } from "./types";

function mapChanges(changes: CSSVariableChange[], mappings: CSSVariableMappings) {
  const patch = {};
  for (const change of changes) {
    const mapping = mappings.find((entry) => entry.cssVariable === change.name);
    if (mapping) {
      set(patch, mapping.graphPath, CSS_VALUE_CONVERTERS[mapping.typeConverter](change.value));
    }
  }
  return patch;
}

export function mapCSSChangesToGraphColors(changes: CSSVariableChange[]): TGraphColorsPatch {
  return mapChanges(changes, COLOR_MAPPINGS);
}

export function mapCSSChangesToGraphConstants(changes: CSSVariableChange[]): TGraphConstantsPatch {
  return mapChanges(changes, CONSTANT_MAPPINGS);
}

export function mapCSSChangesToGraphSettings(changes: CSSVariableChange[]): TGraphSettingsPatch {
  return mapChanges(changes, SETTINGS_MAPPINGS);
}

function mapToCSSVariables(config: object, mappings: CSSVariableMappings): Record<string, string> {
  const result: Record<string, string> = {};
  for (const mapping of mappings) {
    const value = get(config, mapping.graphPath);
    if (value !== undefined) result[mapping.cssVariable] = String(value);
  }
  return result;
}

export function mapGraphColorsToCSSVariables(colors: TGraphColors): Record<string, string> {
  return mapToCSSVariables(colors, COLOR_MAPPINGS);
}

export function mapGraphConstantsToCSSVariables(constants: TGraphConstants): Record<string, string> {
  return mapToCSSVariables(constants, CONSTANT_MAPPINGS);
}

export function mapGraphSettingsToCSSVariables(settings: TGraphSettingsConfig): Record<string, string> {
  return mapToCSSVariables(settings, SETTINGS_MAPPINGS);
}

/**
 * Filters CSS variable changes to only include supported variables
 * @param changes - Array of CSS variable changes
 * @returns Filtered array containing only supported CSS variables
 */
export function filterSupportedCSSChanges(changes: CSSVariableChange[]): CSSVariableChange[] {
  return changes.filter((change) => SUPPORTED_CSS_VARIABLES.has(change.name));
}
