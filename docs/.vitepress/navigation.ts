/** The site's navigation bar and sidebar. */
import type { DefaultTheme } from "vitepress";

import { API_PACKAGES, PACKAGE_PAGES } from "../scripts/api.ts";

const guideItems: DefaultTheme.SidebarItem[] = [
  { text: "Introduction", link: "/guide/introduction" },
  { text: "Getting started", link: "/guide/getting-started" },
  { text: "Coordinate systems", link: "/guide/projections" },
  { text: "Bundlers", link: "/guide/bundlers" },
  { text: "Contributing", link: "/guide/contributing" },
];

const packageItems: DefaultTheme.SidebarItem[] = PACKAGE_PAGES.map((entry) => ({
  text: entry.slug,
  link: `/packages/${entry.slug}`,
}));

/** The same pages as `packageItems`, typed for the nav menu. */
const packageNavItems: DefaultTheme.NavItemWithLink[] = PACKAGE_PAGES.map((entry) => ({
  text: entry.slug,
  link: `/packages/${entry.slug}`,
}));

const apiItems: DefaultTheme.SidebarItem[] = [
  { text: "Overview", link: "/api/" },
  ...API_PACKAGES.map((entry) => ({ text: entry.name, link: `/api/${entry.slug}` })),
];

export const nav: DefaultTheme.NavItem[] = [
  { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
  { text: "Packages", items: packageNavItems, activeMatch: "/packages/" },
  { text: "API", link: "/api/", activeMatch: "/api/" },
  {
    text: "Demos",
    activeMatch: "/demo/",
    // They are no pages of this site, so the browser has to load them. `docs:demo` builds them.
    items: [
      { text: "KML files", link: "/demo/kml/", target: "_self" },
      { text: "Aviation weather", link: "/demo/avwx/", target: "_self" },
      { text: "Shapefiles", link: "/demo/shapefile/", target: "_self" },
      { text: "Public alerts", link: "/demo/cap-alerts/", target: "_self" },
      { text: "GPX tracks", link: "/demo/gpx/", target: "_self" },
      { text: "Aeronautical data", link: "/demo/aixm/", target: "_self" },
    ],
  },
];

export const sidebar: DefaultTheme.Sidebar = [
  { text: "Guide", items: guideItems },
  { text: "Packages", items: packageItems },
  { text: "API reference", collapsed: true, items: apiItems },
];
