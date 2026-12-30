# Design of `@map-worker/view`

Why the package is as it is. [The README](README.md) says how to use it.

A plugin can draw for the camera of a 3D globe, on a canvas over the whole screen. The core needed no change for it.

- **The camera is a message,** which goes to the plugins right before each request. The core draws as usual, with `SCREEN` as the CRS and the screen in pixels as the box.
- **Nothing is kept in the cache,** since the core does not know the camera.
- **They stay ordinary layer plugins.** `@map-worker/view/plugin`, with the type of the message and `SCREEN`, is the only thing of a protocol that a layer plugin may import.
- **It knows no globe.** The camera is a type of the application that only needs a width and a height.

## Left out

- **Several globes on one worker,** which would need views with names.
- **What is at a pixel.**
- **Layer plugins of this repository** cannot draw for a camera yet: [the plan](../../PLAN.md) has that. A demo with Cesium and KML files, from before the plugins that there are now, is in MapEZ as the tag [`archive/wms-worker-demo`](https://github.com/jjwtay/MapEZ/tree/archive/wms-worker-demo).
