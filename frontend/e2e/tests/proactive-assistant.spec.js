import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "./support/mockApi.js";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-28T12:00:00Z"));
});

test("overdue nudge drafts a question without inference and respects consent", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const api = await installMockApi(page, {
    aiPlannerEnabled: true,
    initialTasks: [
      fixtureTask(1, "Overdue work", "2026-11-27"),
      { ...fixtureTask(2, "Finished", "2026-11-25"), completed: true },
    ],
  });
  const messages = [];
  await page.route("**/api/ai/copilot", async route => {
    messages.push(route.request().postDataJSON());
    await route.fulfill({ json: { reply: "Start with the overdue task." } });
  });
  await signIn(page);
  const nudge = page.getByRole("group", { name: "Workload suggestion" });
  await expect(nudge).toContainText("1 overdue task");
  expect(api.calls.filter(call => call.pathname.startsWith("/api/ai/"))).toHaveLength(0);
  await nudge.getByRole("button", { name: "Draft a plan with Copilot" }).click();
  const composer = page.getByRole("textbox", { name: "Ask a question" });
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("Help me triage my overdue tasks. What should I tackle first?");
  await expect(page.getByRole("button", { name: "Send question" })).toBeDisabled();
  expect(messages).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const chat = page.getByRole("region", { name: "AI Productivity Copilot" });
  await chat.getByRole("checkbox").check();
  await chat.getByRole("button", { name: "Send question" }).click();
  await expect(chat.getByRole("log")).toContainText("Start with the overdue task.");
  expect(messages).toHaveLength(1);
});

test("busy-day nudge preserves an existing draft and can be dismissed", async ({ page }) => {
  await installMockApi(page, {
    aiPlannerEnabled: true,
    initialTasks: [1, 2, 3].map(id => fixtureTask(id, "Due today " + id, "2026-11-28")),
  });
  await signIn(page);
  const hub = page.getByRole("region", { name: "TaskFlow AI" });
  const nudge = hub.getByRole("group", { name: "Workload suggestion" });
  await expect(nudge).toContainText("3 tasks due today");
  await hub.getByRole("button", { name: /Ask Copilot/ }).click();
  const composer = page.getByRole("textbox", { name: "Ask a question" });
  await composer.fill("My own unfinished question");
  await hub.getByRole("button", { name: "Close", exact: true }).click();
  await nudge.getByRole("button", { name: "Draft a plan with Copilot" }).click();
  await expect(composer).toHaveValue("My own unfinished question");
  await hub.getByRole("button", { name: "Close", exact: true }).click();
  await nudge.getByRole("button", { name: "Dismiss workload suggestion" }).click();
  await expect(nudge).toHaveCount(0);
  await expect(hub.getByRole("button", { name: /Ask Copilot/ })).toBeFocused();
});

test("no nudge appears after a failed task read", async ({ page }) => {
  await installMockApi(page, {
    failTaskReads: 1,
    initialTasks: [fixtureTask(1, "Overdue work", "2026-11-27")],
  });
  await signIn(page);
  const nudge = page.getByRole("group", { name: "Workload suggestion" });
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(nudge).toHaveCount(0);
  await retry.click();
  await expect(nudge).toContainText("1 overdue task");
});

test("an upcoming deadline cluster suggests planning ahead and ignores farther dates", async ({ page }) => {
  await installMockApi(page, {
    aiPlannerEnabled: true,
    initialTasks: [
      ...[1, 2, 3].map(id => fixtureTask(id, "Near deadline " + id, "2026-12-04")),
      ...[4, 5, 6, 7].map(id => fixtureTask(id, "Far deadline " + id, "2026-12-06")),
    ],
  });
  await signIn(page);
  const nudge = page.getByRole("group", { name: "Workload suggestion" });
  await expect(nudge).toContainText("3 tasks due");
  await nudge.getByRole("button", { name: "Draft a plan with Copilot" }).click();
  await expect(page.getByRole("textbox", { name: "Ask a question" })).toHaveValue(
    "Help me plan ahead for the tasks due on 2026-12-04. What can I start earlier?",
  );
});
