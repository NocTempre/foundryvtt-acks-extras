/**
 * The posts the Arbrethil class variants are read from: a registry of
 * slug, title, canonical address and credit. The posts are an author's blog
 * (not a registry book, so `BOOKS` never holds them); a post's text is
 * brought in by a Judge and never shipped. The address is where a reader is sent
 * and where the credit points.
 * `dataUrl` is the post's raw JSON as the blog serves it, which a Judge copies
 * or saves from the browser.
 */

/** The blog's origin: where the posts live. */
export const ARB_ORIGIN = "https://arbrethil.substack.com";

/** Where a reader subscribes to the blog. */
export const ARB_SUBSCRIBE = `${ARB_ORIGIN}/subscribe`;

/** The source id a post's staging records are keyed by. */
export const ARB_SOURCE = "arb";

/** Who the posts are credited to, on every document made from them. */
export const ARB_CREDIT = "Arbrethil";

/** The blog's own name: the folder of what it alone prints, its classes, their powers and the spells made for its lists. */
export const ARB_PUBLICATION = "Annals of the North";

/** The post whose classes convert a class another book prints in ACKS I. */
const CONVERSIONS = "acks-ii-class-conversions";

/**
 * The seven posts, in the order the panel lists them: `{slug, title, url,
 * dataUrl, credit, folder}`. `slug` is the post's address segment and the key of its staging
 * file; `title` is the post's own title; `folder` is where its documents are filed, the
 * author's name for a conversion of a printed class and the blog's for the rest.
 */
export const ARB_POSTS = Object.freeze(
  [
    [CONVERSIONS, "ACKS II Class Conversions"],
    ["new-class-the-swashbuckler", "New Class: the Swashbuckler"],
    ["variant-demihumans", "Variant Demihumans"],
    ["the-venturer-archetype", "The Venturer Archetype"],
    ["why-not-npc-classes", "Why Not NPC Classes?"],
    ["customizing-the-clergy", "Customizing the Clergy"],
    ["the-essential-divine-repertoire", "The Essential Divine Repertoire"],
  ].map(([slug, title]) => Object.freeze({ slug, title, url: `${ARB_ORIGIN}/p/${slug}`, dataUrl: `${ARB_ORIGIN}/api/v1/posts/${slug}`, credit: ARB_CREDIT, folder: slug === CONVERSIONS ? ARB_CREDIT : ARB_PUBLICATION })),
);

/**
 * The post a slug names.
 * @param {string} slug
 * @returns {{slug: string, title: string, url: string, dataUrl: string, credit: string, folder: string}|null}
 */
export const postOf = (slug) => ARB_POSTS.find((p) => p.slug === slug) ?? null;
