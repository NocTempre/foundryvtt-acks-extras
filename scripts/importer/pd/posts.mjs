/**
 * The post the community dinosaurs are read from: a registry of slug, title,
 * canonical address and credit, as `arb/posts.mjs` is for the Arbrethil class
 * variants. The post is an author's blog (not a registry book, so `BOOKS` never
 * holds it); its text is brought in by a Judge and never shipped. The address
 * is where a reader is sent and where the credit points; `dataUrl` is the
 * post's raw JSON as the blog serves it, which a Judge copies or saves from the
 * browser.
 */

/** The blog's origin: where the post lives. */
export const PD_ORIGIN = "https://pedanticdemography.substack.com";

/** Where a reader subscribes to the blog. */
export const PD_SUBSCRIBE = `${PD_ORIGIN}/subscribe`;

/** The source id a post's staging records are keyed by. */
export const PD_SOURCE = "pd";

/** Who the post is credited to, on every document made from it, and the folder its documents are filed in. */
export const PD_CREDIT = "Pedantic Demography";

/** The blog's own name, as the band's group heading names it beside its author. */
export const PD_PUBLICATION = "Pedantic's Substack";

/** The optional module the creatures' pictures are files of: game-icons.net's set, CC BY 3.0, referenced by path and never copied. */
export const PD_ICON_MODULE = "game-icons-net";

/** The one style of that set every creature's picture is drawn from, so the post's creatures look alike as a group. */
export const PD_ICON_ROOT = `modules/${PD_ICON_MODULE}/blackbackground/`;

/** The path of a map row's icon name, or null for none. */
export const pdIconPath = (name) => (name ? `${PD_ICON_ROOT}${name}.svg` : null);

/**
 * The posts, in the order the panel lists them: `{slug, title, url, dataUrl,
 * credit, folder}`, the shape `arb/posts.mjs` gives its own.
 */
export const PD_POSTS = Object.freeze(
  [["dinosaurs-for-acks-ii", "Dinosaurs for ACKS II"]].map(([slug, title]) =>
    Object.freeze({ slug, title, url: `${PD_ORIGIN}/p/${slug}`, dataUrl: `${PD_ORIGIN}/api/v1/posts/${slug}`, credit: PD_CREDIT, folder: PD_CREDIT }),
  ),
);
