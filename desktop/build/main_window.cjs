/** The app opens with a small splash window. Tests need the main window behind it. */
module.exports.mainWindow = async (app, timeout = 90000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const page = app
      .windows()
      .find((item) => item.url().startsWith("servus://app/"));
    if (page) {
      await page.waitForLoadState();
      return page;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The main window did not open.");
};
