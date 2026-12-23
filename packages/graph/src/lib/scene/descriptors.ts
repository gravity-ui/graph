import type { TSceneLevel } from "../../services/scene/types";
import type { GraphClassConstructor } from "../../utils/types/classes";

import type { Component } from "./Component";

export type CoreComponentProps = Record<string, unknown>;
export type ComponentOptions<Instance> = {
  /** Mount immediately, but wait for an eligible level and viewport to publish. Empty means logic only. */
  readonly lod?: readonly TSceneLevel[];
  readonly key?: string | number;
  readonly ref?: ((instance: Instance) => void) | string;
};

export type ComponentConstructor = GraphClassConstructor<Component>;
export type ComponentProps<C extends ComponentConstructor> = ConstructorParameters<C>[0];
export type OptionalFactoryProps<C extends ComponentConstructor> =
  [] extends ConstructorParameters<C> ? true : {} extends ComponentProps<C> ? true : false;
export type DescriptorProps<C extends ComponentConstructor> =
  | ComponentProps<C>
  | (OptionalFactoryProps<C> extends true ? undefined : never);

// A private member keeps spread copies from recreating a checked descriptor structurally.
// The readonly view prevents consumers from changing its class/props/ref after type erasure.
export class CheckedDescriptor<Props, C extends ComponentConstructor, Instance> {
  private declare readonly descriptorBrand: void;

  constructor(
    public readonly props: Readonly<Props>,
    public readonly options: ComponentOptions<Instance>,
    public readonly klass: C
  ) {}
}

export type ComponentDescriptor<C extends ComponentConstructor> = CheckedDescriptor<
  DescriptorProps<C>,
  C,
  InstanceType<C>
>;

/** Heterogeneous children erase class-specific props and refs only after factory validation. */
export type ChildDescriptor = CheckedDescriptor<CoreComponentProps | undefined, ComponentConstructor, never>;

export type FactoryArguments<C extends ComponentConstructor> =
  OptionalFactoryProps<C> extends true
    ? [props?: ComponentProps<NoInfer<C>>, options?: ComponentOptions<InstanceType<NoInfer<C>>>]
    : [props: ComponentProps<NoInfer<C>>, options?: ComponentOptions<InstanceType<NoInfer<C>>>];

export { reportDuplicateKeys } from "../descriptors";
