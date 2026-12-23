import { Component, Layer } from "@gravity-ui/graph";
import type { ChildDescriptor, ComponentProps, LayerProps, TPoint, TRect, TScenePrimitive } from "@gravity-ui/graph";

const message = "Проверить поля перед записью";
const size = { width: 248, height: 56 };

/** The scene owns the hit target. The layer presents its paper and caption on two other surfaces. */
class Comment extends Component<ComponentProps, TPoint> {
  public override readonly cursor = "grab";
  public override state = { x: 320, y: 320 };

  protected override onMount(): void {
    let origin: TPoint;
    this.onDrag({
      isDraggable: (event) => event.button === 0,
      onDragStart: () => {
        origin = this.state;
      },
      onDragUpdate: ({ diffX, diffY }) => this.setState({ x: origin.x + diffX, y: origin.y + diffY }),
      onDragCancel: () => this.setState(origin),
    });
  }

  protected override position(): TPoint {
    return this.state;
  }

  protected override hitBounds(): TRect {
    return { x: 0, y: 0, ...size };
  }

  protected override shouldRebuildDrawing(): boolean {
    return false;
  }

  protected override usesSceneLevels(): boolean {
    return false;
  }
}

export class CommentLayer extends Layer {
  private dirty = true;

  constructor(props: LayerProps) {
    // Above the background and below blocks and connections. The live-view export includes this canvas.
    const surface = {
      zIndex: 1,
      classNames: ["operation-comments", "no-pointer-events"],
      transformByCameraPosition: true,
    };
    super({ ...props, canvas: surface, html: surface });
  }

  protected override afterInit(): void {
    const comment = this.mountComponent(Comment.create({}));
    const html = this.getHTML();
    if (!html) throw new Error("Missing comment surface");
    const caption = html.ownerDocument.createElement("div");
    caption.textContent = message;
    Object.assign(caption.style, {
      width: `${size.width}px`,
      lineHeight: `${size.height}px`,
      textAlign: "center",
      color: "#674615",
      font: `500 14px/${size.height}px system-ui, sans-serif`,
      userSelect: "none",
    });
    html.appendChild(caption);

    // Paint once at the end of the frame with the same position as HitTest.
    let drawn: TPoint | undefined;
    const stop = this.props.graph.scene.onFrameEnd(() => {
      if (!this.dirty && drawn === comment.state) return;
      this.resetTransform();
      const { x, y } = comment.state;
      const ctx = this.requireCanvasContext();
      ctx.fillStyle = "#ffeeb5";
      ctx.beginPath();
      ctx.roundRect(x, y, size.width, size.height, 8);
      ctx.fill();
      caption.style.transform = `translate(${x}px, ${y}px)`;
      drawn = comment.state;
      this.dirty = false;
    });
    this.eventAbortController.signal.addEventListener(
      "abort",
      () => {
        stop();
        caption.remove();
      },
      { once: true }
    );
    super.afterInit();
  }

  protected override render(): void {
    this.dirty = true;
  }
}

/** A decoration follows the comment but leaves picking and Fit to its owner. */
class Accent extends Component {
  protected override hitBounds(): undefined {
    return undefined;
  }

  protected override buildDrawing(): readonly TScenePrimitive[] {
    return [{ kind: "rect", x: 4, y: 8, width: 4, height: 40, radius: 2, fill: "#b07125" }];
  }
}

/** Same drag operation and hit box on the graph's own renderer, without a separate surface. */
class SceneComment extends Comment {
  protected override usesSceneLevels(): boolean {
    return true;
  }

  protected override shouldUpdateChildren(): boolean {
    return false;
  }

  protected override updateChildren(): ChildDescriptor[] {
    return [Accent.create({ interactive: false, affectsUsableRect: false }, { key: "accent" })];
  }

  protected override buildDrawing(): readonly TScenePrimitive[] {
    return [
      { kind: "rect", x: 0, y: 0, ...size, radius: 8, fill: "#ffeeb5" },
      {
        kind: "text",
        ...size,
        x: 0,
        y: 0,
        family: "sans-serif",
        text: message,
        size: 14,
        lineHeight: 18,
        color: "#674615",
        align: "center",
        verticalAlign: "middle",
      },
    ];
  }
}

export class SceneCommentLayer extends Layer {
  protected override afterInit(): void {
    this.mountComponent(SceneComment.create({}));
    super.afterInit();
  }
}
