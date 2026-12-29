/** The files of Natural Earth, for the page, the worker and the script that writes the indexes. */

/** One version, since an index only fits the file that it was made of. */
const FOLDER = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2";

export const ROADS = `${FOLDER}/10m_cultural/ne_10m_roads.shp`;
export const COASTS = [
  `${FOLDER}/10m_physical/ne_10m_coastline.shp`,
  `${FOLDER}/50m_physical/ne_50m_coastline.shp`,
  `${FOLDER}/110m_physical/ne_110m_coastline.shp`,
] as const;

/** The detailed one, and one for maps from far away. */
export const COUNTRIES = [
  `${FOLDER}/10m_cultural/ne_10m_admin_0_countries.shp`,
  `${FOLDER}/50m_cultural/ne_50m_admin_0_countries.shp`,
] as const;

/** Those with an index. The smallest one is loaded whole, and needs none. */
export const INDEXED: readonly string[] = [ROADS, COASTS[0], COASTS[1], ...COUNTRIES];

/** The name of a file without its folders and extension. */
export const nameOf = (path: string): string => path.replace(/^.*\//, "").replace(/\.[^.]*$/, "");
