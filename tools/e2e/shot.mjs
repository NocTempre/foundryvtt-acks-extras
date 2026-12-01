/**
 * A screenshot of one window or element for a guide or a gallery, composed
 * as the capture driver composed it: every other window closed, the toasts
 * cleared and the notification tray hidden for the frame. `shot(locator, file)`
 * writes a PNG of the locator's box and answers `file`.
 */
export async function shot(locator, file) {
  const page = locator.page();
  const keep = await locator.evaluate((el) => el.closest(".application")?.id ?? "");
  await page.evaluate(async (id) => {
    for (const app of [...foundry.applications.instances.values()].filter((a) => a.hasFrame && a.id !== id)) await app.close({ animate: false }).catch(() => {});
    ui.notifications.clear();
  }, keep);
  const tray = await page.addStyleTag({ content: "#notifications, #notifications * { visibility: hidden !important; }" });
  try {
    await locator.screenshot({ path: file, animations: "disabled" });
  } finally {
    await tray.evaluate((el) => el.remove());
  }
  return file;
}
