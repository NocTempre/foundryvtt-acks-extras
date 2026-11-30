/**
 * The posts the Arbrethil class variants are read from: a registry of
 * slug, title, canonical address and credit. The posts are an author's blog
 * (not a registry book, so `BOOKS` never holds them); a post's text is fetched
 * on a Judge's press and never shipped. The address is where a reader is sent
 * and where the credit points; the fetch source is `fetch.mjs`'s alone.
 */

/** The source id a post's staging records are keyed by. */
export const ARB_SOURCE = "arb";

/** Who the posts are credited to, on every document made from them. */
export const ARB_CREDIT = "Arbrethil";

/**
 * The seven posts, in the order the panel lists them: `{slug, title, url,
 * credit}`. `slug` is the post's address segment and the key of its staging
 * file; `title` is the post's own title.
 */
export const ARB_POSTS = Object.freeze(
  [
    ["acks-ii-class-conversions", "ACKS II Class Conversions"],
    ["new-class-the-swashbuckler", "New Class: the Swashbuckler"],
    ["variant-demihumans", "Variant Demihumans"],
    ["the-venturer-archetype", "The Venturer Archetype"],
    ["why-not-npc-classes", "Why Not NPC Classes?"],
    ["customizing-the-clergy", "Customizing the Clergy"],
    ["the-essential-divine-repertoire", "The Essential Divine Repertoire"],
  ].map(([slug, title]) => Object.freeze({ slug, title, url: `https://arbrethil.substack.com/p/${slug}`, credit: ARB_CREDIT })),
);

/**
 * The post a slug names.
 * @param {string} slug
 * @returns {{slug: string, title: string, url: string, credit: string}|null}
 */
export const postOf = (slug) => ARB_POSTS.find((p) => p.slug === slug) ?? null;
