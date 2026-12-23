import type { GraphClassConstructor } from "../utils/types/classes";

import type { CoreComponent } from "./CoreComponent";

export type CoreComponentProps = Record<string, unknown>;
export type CoreComponentContext = Record<string, unknown>;
export type TComponentMode = "retained" | "immediate";
export type ComponentOptions<Instance> = {
  readonly key?: string | number;
  readonly ref?: ((instance: Instance) => void) | string;
};

export type TCoreComponent = CoreComponent<CoreComponentProps, CoreComponentContext>;
export type ComponentConstructor = GraphClassConstructor<CoreComponent>;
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

/** Component classes whose duplicate child keys were reported (once per class). */
const reportedDuplicateKeys = new WeakSet<object>();

/**
 * Development error for two child descriptors with one key: the reconcile maps both to one component, so the second
 * never gets its own (a scene child would never draw, an anchor would vanish).
 */
export function reportDuplicateKeys(owner: object, keys: readonly string[]): void {
  if (reportedDuplicateKeys.has(owner.constructor)) return;
  const seen = new Set<string>();
  for (const key of keys) {
    if (!seen.has(key)) {
      seen.add(key);
      continue;
    }
    reportedDuplicateKeys.add(owner.constructor);
    console.error(
      `${owner.constructor.name}: two children share the key ${JSON.stringify(key)}; the second gets no component. ` +
        "Give each child descriptor its own key (an anchor's key is its id)."
    );
    return;
  }
}
