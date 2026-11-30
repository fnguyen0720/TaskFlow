import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "./support/mockApi.js";

test("Copilot requires consent, supports follow-ups and does not mutate tasks", async ({ page }) => {
  const api = await installMockApi(page, { aiPlannerEnabled: true, initialTasks: [fixtureTask(8, "Study AWS", "2026-12-01")] });
  const requests = [];
  await page.route("**/api/ai/copilot", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { reply: "Start with Study AWS.", workspace: { open: 21, overdue: 4, dueToday: 2, dueNextSevenDays: 7, highPriority: 5, blocked: 1, unscheduled: 8 } } });
  });
  await signIn(page);
  await page.getByRole("button", { name: /Ask Copilot/ }).click();
  const chat = page.getByRole("region", { name: "AI Productivity Copilot" });
  await chat.getByRole("button", { name: "What should I work on next?" }).click();
  await expect(chat.getByRole("button", { name: "Send question" })).toBeDisabled();
  expect(requests).toHaveLength(0);
  await chat.getByRole("checkbox").check();
  await chat.getByRole("button", { name: "Send question" }).click();
  await expect(chat.getByRole("log")).toContainText("Start with Study AWS.");
  await chat.getByText("Workspace snapshot · UTC").click();
  await expect(chat.getByText("21 open", { exact: true })).toBeVisible();
  await expect(chat.getByText("4 overdue", { exact: true })).toBeVisible();
  await chat.getByRole("textbox", { name: "Ask a question" }).fill("Why?");
  await chat.getByRole("button", { name: "Send question" }).click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(chat.getByRole("log")).toContainText("Why?");
  expect(requests[1].messages.map(m => m.role)).toEqual(["user", "assistant", "user"]);
  expect(requests[1].consent).toBe(true);
  expect(api.calls.filter(c => c.method !== "GET" && c.pathname.startsWith("/api/tasks"))).toHaveLength(0);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await chat.getByRole("button", { name: "Clear chat" }).click();
  await expect(chat.getByRole("log")).not.toContainText("Study AWS");
  await expect(chat.getByRole("checkbox")).not.toBeChecked();
  await expect(chat.getByText("Workspace snapshot · UTC")).toHaveCount(0);
});

test("Copilot renders bounded Markdown safely, supports keyboard and scrolls inside the transcript", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installMockApi(page, { aiPlannerEnabled: true, initialTasks: [fixtureTask(8, "Study AWS", "2026-12-01")] });
  const requests = [];
  await page.route("**/api/ai/copilot", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { reply: "**Study AWS**\n- First step\n- Next step\n<img src=x onerror=alert(1)>\n[unsafe](javascript:alert(1))\n" + "Long text ".repeat(90) } });
  });
  await signIn(page);
  await page.getByRole("button", { name: /Ask Copilot/ }).click();
  const chat = page.getByRole("region", { name: "AI Productivity Copilot" });
  const input = chat.getByRole("textbox", { name: "Ask a question" });
  await input.fill("Test");
  await input.press("Enter");
  expect(requests).toHaveLength(0);
  await chat.getByRole("checkbox").check();
  await input.press("Shift+Enter");
  await expect(input).toHaveValue("Test\n");
  await input.press("Enter");
  const log = chat.getByRole("log");
  await expect(log.locator(".copilot-markdown strong")).toHaveText("Study AWS");
  await expect(log.locator("li")).toHaveCount(2);
  await expect(log.locator("img, a, script")).toHaveCount(0);
  await expect(log).toContainText("<img src=x onerror=alert(1)>");
  await expect.poll(() => log.evaluate(el => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop))).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(requests).toHaveLength(1);
});

test("Copilot applies an edited proposal only after confirmation and safely retries", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installMockApi(page, { aiPlannerEnabled: true });
  const approvals = [];
  await page.route("**/api/ai/copilot", route => route.fulfill({
    json: { reply: "Review a new task.", action: { kind: "create", token: "proposal", title: "Draft task", priority: "Low" } },
  }));
  await page.route("**/api/ai/copilot/actions/apply", async route => {
    approvals.push(route.request().postDataJSON());
    await route.fulfill({ status: approvals.length === 1 ? 503 : 200, json: {} });
  });
  await signIn(page);
  await page.getByRole("button", { name: /Ask Copilot/ }).click();
  const chat = page.getByRole("region", { name: "AI Productivity Copilot" });
  await chat.getByRole("checkbox").check();
  await chat.getByRole("textbox", { name: "Ask a question" }).fill("Create a task");
  await chat.getByRole("button", { name: "Send question" }).click();
  const card = chat.getByRole("form", { name: "Review: Create task" });
  await card.getByLabel("Task title").fill("Edited task");
  await card.getByLabel("Priority").selectOption("High");
  await card.getByLabel("Due date").fill("2026-12-12");
  expect(approvals).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await card.getByRole("button", { name: "Confirm change" }).click();
  await expect(card.getByRole("alert")).toContainText("safely retry");
  await card.getByRole("button", { name: "Confirm change" }).click();
  await expect(chat.getByRole("status")).toContainText("Change applied");
  expect(approvals).toEqual(Array(2).fill({ confirm: true, token: "proposal",
    title: "Edited task", priority: "High", dueDate: "2026-12-12" }));
});

test("Copilot memory saves explicit preferences, reloads, and clears", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installMockApi(page, { aiPlannerEnabled: true });
  let memory = null;
  const calls = [];
  await page.route("**/api/ai/copilot/memory", async route => {
    const method = route.request().method();
    calls.push(method);
    if (method === "PUT") memory = route.request().postDataJSON();
    if (method === "DELETE") { memory = null; return route.fulfill({ status: 204 }); }
    return route.fulfill({ json: { memory } });
  });
  async function openMemory() {
    await page.getByRole("button", { name: /Ask Copilot/ }).click();
    expect(calls.at(-1)).not.toBe("GET");
    await page.getByText("Copilot memory", { exact: true }).click();
    return page.getByRole("form", { name: "Copilot memory preferences" });
  }
  await signIn(page);
  let form = await openMemory();
  await form.getByLabel("Reply style").selectOption("brief");
  await form.getByLabel("Focus block").selectOption("25");
  expect(calls).toEqual(["GET"]);
  await form.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
  expect(memory).toEqual({ replyStyle: "brief", planningPreference: null, focusMinutes: 25 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.reload();
  form = await openMemory();
  await expect(form.getByLabel("Reply style")).toHaveValue("brief");
  await expect(form.getByLabel("Focus block")).toHaveValue("25");
  await form.getByRole("button", { name: "Clear memory" }).click();
  await expect(page.getByText("Memory cleared.")).toBeVisible();
  await expect(form.getByLabel("Reply style")).toHaveValue("");
  await expect(form.getByRole("button", { name: "Save preferences" })).toBeDisabled();
  expect(calls).toEqual(["GET", "PUT", "GET", "DELETE"]);
});

test("Copilot batch preview sends only selected and edited changes", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installMockApi(page, { aiPlannerEnabled: true });
  const requests = [];
  const undoRequests = [];
  await page.route("**/api/ai/copilot", route => route.fulfill({ json: {
    reply: "Review the proposed changes.",
    batch: { token: "batch-preview", changes: [
      { kind: "reschedule", taskTitle: "Learn AWS", dueDate: "2026-12-04" },
      { kind: "priority", taskTitle: "Review résumé", priority: "High", currentPriority: "Medium" },
    ] },
  } }));
  await page.route("**/api/ai/copilot/actions/batch", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { alreadyApplied: false, undoToken: "undo-token", changes: [
      { taskTitle: "Learn AWS", dateChanged: true, previousDueDate: null, dueDate: "2026-12-06" },
    ] } });
  });
  await page.route("**/api/ai/copilot/actions/batch/undo", async route => {
    undoRequests.push(route.request().postDataJSON());
    await route.fulfill({ json: { alreadyUndone: false } });
  });
  await signIn(page);
  await page.getByRole("button", { name: /Ask Copilot/ }).click();
  const chat = page.getByRole("region", { name: "AI Productivity Copilot" });
  await chat.getByRole("checkbox").check();
  await chat.getByRole("textbox", { name: "Ask a question" }).fill("Move Learn AWS to Friday and raise the résumé priority.");
  await chat.getByRole("button", { name: "Send question" }).click();
  const preview = chat.getByRole("form", { name: "Review task changes" });
  await preview.getByRole("checkbox", { name: /Review résumé/ }).uncheck();
  await preview.getByLabel("Due date").fill("2026-12-06");
  expect(requests).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await preview.getByRole("button", { name: "Confirm selected changes (1)" }).click();
  await expect(chat.getByText("Selected changes applied.")).toBeVisible();
  expect(requests).toEqual([{ confirm: true, token: "batch-preview",
    changes: [{ index: 0, priority: null, dueDate: "2026-12-06" }] }]);
  const receipt = chat.getByRole("region", { name: "Applied batch" });
  await expect(receipt.getByText("No due date → 2026-12-06", { exact: false })).toBeVisible();
  expect(undoRequests).toHaveLength(0);
  await receipt.getByRole("button", { name: "Undo changes" }).click();
  await expect(chat.getByText("Batch changes undone.")).toBeVisible();
  expect(undoRequests).toEqual([{ token: "undo-token" }]);
});
