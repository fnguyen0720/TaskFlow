import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "../tests/support/mockApi.js";

test("installed shell reloads offline and signing out removes the saved copy", async ({ page, context }) => {
  const task = { ...fixtureTask(1, "Offline review", "2026-12-04"), notes: "KEEP_NOTES_ON_SERVER" };
  const api = await installMockApi(page, { initialTasks: [task] });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText(task.title);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  expect(await page.evaluate(() => localStorage.getItem("taskflow_offline_tasks"))).toBeNull();
  await page.getByRole("checkbox", { name: "Save tasks for offline viewing" }).check();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("taskflow_offline_tasks")))
    .toContain(task.title);
  expect(await page.evaluate(() => localStorage.getItem("taskflow_offline_tasks")))
    .not.toContain("KEEP_NOTES_ON_SERVER");

  await context.setOffline(true);
  await page.reload();
  const offline = page.getByRole("region", { name: "Offline task list" });
  await expect(offline).toContainText(task.title);
  await expect(offline.locator("time")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveCount(0);
  const paths = await page.evaluate(async () => {
    const keys = await caches.keys();
    return (await Promise.all(keys.map(async key =>
      (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname)))).flat();
  });
  expect(paths.some(path => path.includes("mock-api") || path.includes("browser-session"))).toBe(false);

  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(offline).not.toContainText(task.title);
  expect(await page.evaluate(() => localStorage.getItem("taskflow_offline_tasks"))).toBeNull();
  await page.reload();
  await expect(offline).toContainText("No saved task list is available");
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Sign In", exact: true })).toBeVisible();
  await expect.poll(() => api.calls.some(call => call.pathname === "/browser-session/logout")).toBe(true);
});

test("an offline reload never displays a copy from a different session", async ({ page, context }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(1, "Previous account task", "2026-12-04")] });
  await signIn(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("checkbox", { name: "Save tasks for offline viewing" }).check();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("taskflow_offline_tasks")))
    .toContain("Previous account task");
  await page.evaluate(() => localStorage.setItem("taskflow_browser_session", "different-session"));
  await context.setOffline(true);
  await page.reload();
  const offline = page.getByRole("region", { name: "Offline task list" });
  await expect(offline).toContainText("No saved task list is available");
  await expect(offline).not.toContainText("Previous account task");
});
