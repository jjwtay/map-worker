# What the demos share

The demos of the layer plugins are in `packages/*/examples/`. This folder has what they have in common. It is no package, and is not published.

- **`page/`** has helpers for the page: finding and making elements, legends, files that are chosen or dropped, errors, and going to a box on the map.
- **`page.css`** has the styles of every page. **`panel.css`** adds those for sections beside the map, and for legends. The `style.css` of a demo imports one of the two, and has the rest.
- **`vite.ts`** has `demoConfig`, which makes the settings for Vite. A demo says which modules its worker loads by their URLs, and what they import.

The `main.ts` of each demo stays its own, since it shows how to use the plugin. Put something here when a second demo needs it.
