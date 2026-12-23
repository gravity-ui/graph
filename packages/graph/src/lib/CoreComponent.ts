import type { CoreComponentContext, CoreComponentProps } from "./descriptors";
import { LayerNode as Component } from "./scene/LayerNode";

export type {
  ChildDescriptor,
  ComponentConstructor,
  ComponentDescriptor,
  ComponentOptions,
  ComponentProps,
  CoreComponentContext,
  CoreComponentProps,
  TComponentMode,
  TCoreComponent,
} from "./descriptors";

/** Compatibility spelling and two-parameter constructor for pre-scene consumers. */
export interface CoreComponent<
  P extends CoreComponentProps = CoreComponentProps,
  C extends CoreComponentContext = CoreComponentContext,
> extends Component<P, CoreComponentProps, C> {
  setProps(): void;
  setProps<K extends keyof P>(patch?: Pick<P, K>): void;
}
const LegacyConstructor: Pick<typeof Component, keyof typeof Component> & {
  new <P extends CoreComponentProps = CoreComponentProps, C extends CoreComponentContext = CoreComponentContext>(
    props: P,
    parent?: CoreComponent
  ): CoreComponent<P, C>;
} = Component;

export { LegacyConstructor as CoreComponent };
