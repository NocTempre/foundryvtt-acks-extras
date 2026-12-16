/** The one lint plugin here that ships no types of its own. */
declare module "eslint-plugin-no-unsanitized" {
  import type { ESLint } from "eslint";

  const plugin: ESLint.Plugin;
  export default plugin;
}
