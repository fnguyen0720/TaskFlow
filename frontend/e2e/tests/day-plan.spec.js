import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "./support/mockApi.js";

test("day plan previews blocked and overflow tasks and persists a moved focus block", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-30T12:00:00Z") });
  await page.setViewportSize({ width: 375, height: 800 });
  await installMockApi(page, { initialTasks: [
    { ...fixtureTask(1, "Deadline", "2026-11-30T00:00:00Z"), priority: "High" },
    fixtureTask(2, "Waiting", null),
    fixtureTask(3, "Long task", null),
  ] });
  await page.route("**/api/tasks/blocked", route => route.fulfill({ json: [2] }));
  const writes = [];
  page.on("request", request => {
    if (request.method() !== "GET" && /\/api\/tasks(?:\/|$)/.test(request.url())) writes.push(request.url());
  });
  await signIn(page);

  async function openPlan() {
    await page.getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Calendar" }).click();
    await page.getByRole("button", { name: "Time blocks" }).click();
    return page.getByRole("region", { name: "Plan my day" });
  }

  const plan = await openPlan();
  await plan.getByLabel("Deadline").fill("30");
  await plan.getByLabel("Waiting").fill("15");
  await plan.getByLabel("Long task").fill("90");
  await plan.getByRole("button", { name: "Preview day plan" }).click();
  await expect(plan.getByText("Schedule preview")).toBeVisible();
  await expect(plan.getByText("Waiting on a prerequisite", { exact: false })).toBeVisible();
  await expect(plan.getByText("Could not fit in available hours", { exact: false })).toBeVisible();
  await expect(plan.getByText("60 min free", { exact: false })).toBeVisible();
  await plan.getByRole("button", { name: "Approve day plan" }).click();
  const timeline = plan.getByLabel("Focus timeline");
  const bar = timeline.locator('[draggable="true"]');
  const width = (await timeline.boundingBox()).width;
  await bar.dragTo(timeline, {
    sourcePosition: { x: 6, y: 10 },
    targetPosition: { x: Math.round(width / 3) + 6, y: 10 },
  });
  await expect(plan.getByText("09:30–10:00")).toBeVisible();
  await plan.getByLabel("Move block").fill("09:45");
  await plan.getByLabel("Move block").press("Enter");
  await expect(plan.getByText("09:45–10:15")).toBeVisible();

  await page.reload();
  await openPlan();
  await expect(plan.getByText("09:45–10:15")).toBeVisible();
  expect(writes).toEqual([]);
});
