export function dashFlowFragment(name: string): string {
  return /* glsl */ `
vec4 ${name}(PathFragment f, vec4 color) {
  float on = f.params0.x;
  float off = f.params0.y;
  float speed = f.params0.z;
  float phase = graph_dashPhase(f.along, on, off, f.time * speed);
  // The gaps: empty, or the selection color while selected.
  vec4 gap = f.selected > 0.5 ? f.selectionColor : vec4(color.rgb, 0.0);
  float dash = phase > on ? 0.0 : color.a;
  if (f.params0.w > 0.0) dash *= graph_comet(phase, on, speed);
  // The dash over the gap: a comet's tail fades into it.
  return mix(gap, vec4(color.rgb, 1.0), dash);
}`;
}

export function pathGradientFragment(name: string): string {
  return /* glsl */ `
vec4 ${name}(PathFragment f, vec4 color) {
  float t = f.t;
  float speed = f.params0.w;
  if (speed != 0.0) {
    float phase = 6.2831853 * (t - fract(f.time * speed));
    float wave = 0.5 + 0.5 * sin(phase);
    // Sweep the full palette through the interior and smoothly pin both endpoint colours.
    t = mix(t, wave, smoothstep(0.0, 0.15, min(t, 1.0 - t)));
  }
  vec4 fill = vec4(mix(f.params0.rgb, f.params1.rgb, t), color.a);
  if (f.selected > 0.5) {
    float edge = f.halfWidth - min(1.5, f.halfWidth * 0.5);
    fill = mix(fill, f.selectionColor, smoothstep(edge - 0.5, edge, abs(f.across)));
  }
  if (scene_dimColor.a >= 0.0) fill.rgb = mix(fill.rgb, scene_dimColor.rgb, graph_vDim);
  return fill;
}`;
}
