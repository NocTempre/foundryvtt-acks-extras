/** The module's own files by the address Foundry serves them at, as a page of a Playwright walk imports them. What one exports is said where it is imported. */
declare module "/modules/acks-extras/*" {
  const served: Readonly<Record<string, unknown>>;
  export default served;
}
