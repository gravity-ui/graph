# Changelog

## Unreleased (v2)

- Enabled anchor protection vetoes default primary-button movement in graph capture, including modified drags and stopped delivery. Later handlers see `defaultPrevented` even for an accepted connection. Explicit claims still participate. Set `captureAnchors: false` to allow default movement on unclaimed gestures.
