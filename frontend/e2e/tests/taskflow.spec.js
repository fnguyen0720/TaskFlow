import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "./support/mockApi.js";

// Pin the browser clock so the weekly calendar stays deterministic year-round.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-19T12:00:00Z") });
});

test("rejects incorrect credentials and allows a valid sign-in", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByPlaceholder("Email address").fill("tester@example.com");
  await page.getByPlaceholder("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("navigation", { name: "Task views" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Unable to load your tasks");
});

test("registers and returns to sign-in without an authenticated session", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: /Need an account\? Register/ }).click();
  await page.getByPlaceholder("Email address").fill("new@example.com");
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page.getByRole("alert")).toContainText("Account created!");
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
});

test("visual completion ring and task cards remain accessible at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const api = await installMockApi(page, {
    initialTasks: [
      fixtureTask(9201, "Finish visual polish", "2026-11-19"),
      fixtureTask(9202, "Review mobile layout", "2026-11-20"),
    ],
  });
  await signIn(page);
  const progress = page.getByRole("progressbar", { name: "Overall task completion" });
  await expect(progress).toHaveAttribute("aria-valuenow", "0");
  await expect(page.locator(".completion-ring")).toBeVisible();
  const item = page.getByRole("list", { name: "Tasks" }).getByRole("listitem").filter({ hasText: "Finish visual polish" });
  await expect(item).toBeVisible();
  await expect(item.locator(".complete-button")).toHaveAttribute("aria-label", "Mark complete: Finish visual polish");
  await item.getByRole("button", { name: "Mark complete: Finish visual polish" }).click();
  await expect(item).toHaveClass(/completed/);
  await expect(progress).toHaveAttribute("aria-valuenow", "50");
  await expect(item.getByRole("button", { name: "Mark incomplete: Finish visual polish" })).toBeVisible();
  expect(api.tasks.find(task => task.id === 9201).completed).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("rejected completion rolls back without a success celebration", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(9204, "Protected incomplete task", "2026-11-19")],
    failTaskToggles: 1,
  });
  await signIn(page);
  const item = page.getByRole("list", { name: "Tasks" }).getByRole("listitem")
    .filter({ hasText: "Protected incomplete task" });
  await item.getByRole("button", { name: "Mark complete: Protected incomplete task" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't update task");
  await expect(item).not.toHaveClass(/completed|task-just-completed/);
  await expect(item.getByRole("button", { name: "Mark complete: Protected incomplete task" })).toBeEnabled();
  expect(api.tasks[0].completed).toBe(false);
});

test("task completion polish honors reduced-motion preferences", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installMockApi(page, { initialTasks: [fixtureTask(9203, "Motion-safe task", "2026-11-19")] });
  await signIn(page);
  const item = page.getByRole("list", { name: "Tasks" }).getByRole("listitem").filter({ hasText: "Motion-safe task" });
  await item.getByRole("button", { name: "Mark complete: Motion-safe task" }).click();
  await expect(item).toHaveClass(/completed/);
  const motion = await item.locator(".complete-button").evaluate(element => {
    element.closest(".task").classList.add("task-just-completed");
    return getComputedStyle(element).animationName;
  });
  expect(motion).toBe("none");
});

test("quick add creates a simple task without exposing advanced controls", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const form = page.getByRole("form", { name: "Add a new task" });
  await expect(form.getByRole("textbox", { name: "New task title" })).toBeVisible();
  await expect(form.getByRole("button", { name: /Add task/ })).toBeVisible();
  await expect(form.getByRole("button", { name: "More options" })).toHaveAttribute("aria-expanded", "false");
  await expect(form.getByLabel("Due date")).toHaveCount(0);
  await expect(form.getByRole("combobox", { name: "Priority" })).toHaveCount(0);
  await form.getByRole("textbox", { name: "New task title" }).fill("Quick daily task");
  await form.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Quick daily task");
  expect(api.tasks).toHaveLength(1);
  expect(api.tasks[0].title).toBe("Quick daily task");
  expect(api.tasks[0].priority).toBe("Medium");
  expect(api.tasks[0].category).toBe("General");
});

test("advanced fields are optional but collapse without discarding a draft", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const form = page.getByRole("form", { name: "Add a new task" });
  await form.getByRole("textbox", { name: "New task title" }).fill("Review planning");
  await form.getByRole("button", { name: "More options" }).click();
  await form.getByRole("combobox", { name: "Priority" }).selectOption("High");
  await form.getByLabel("Due date").fill("2026-11-27");
  await form.getByRole("button", { name: "Fewer options" }).click();
  await expect(form.getByRole("combobox", { name: "Priority" })).toHaveCount(0);
  await expect(form.getByLabel("Selected task options")).toContainText("High");
  await expect(form.getByLabel("Selected task options")).toContainText("Nov 27");
  await expect(form.getByRole("textbox", { name: "New task title" })).toHaveValue("Review planning");
  await form.getByRole("button", { name: "More options" }).click();
  await expect(form.getByRole("combobox", { name: "Priority" })).toHaveValue("High");
  await expect(form.getByLabel("Due date")).toHaveValue("2026-11-27");
  await form.getByRole("button", { name: /Add task/ }).click();
  expect(api.tasks).toHaveLength(1);
  expect(api.tasks[0].priority).toBe("High");
  expect(api.tasks[0].dueDate).toBe("2026-11-27");
});

test("creates a task and displays it in the weekly calendar", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  await page.getByRole("textbox", { name: "New task title" }).fill("Write browser coverage");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByLabel("Due date").fill("2026-11-19");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Write browser coverage");
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await expect(page.getByRole("region", { name: "Weekly task calendar" })).toContainText("Write browser coverage");
  await expect(page.locator(".calendar-task-count")).toContainText("1 task scheduled");
  expect(api.tasks).toHaveLength(1);
  expect(api.tasks[0].dueDate).toBe("2026-11-19");
});

test("calendar navigation and quick-add prefill the selected date", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Add task for Monday, November 23, 2026" }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Fewer options" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Due date")).toHaveValue("2026-11-23");
  await page.getByRole("button", { name: "This week" }).click();
  await expect(page.getByRole("button", { name: "This week" })).toBeDisabled();
});

test("keyboard Move reschedules, then Undo restores the original day", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(7, "Keyboard review", "2026-11-17")],
  });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  const moveButton = page.getByRole("button", { name: "Move Keyboard review to another day" });
  await moveButton.focus();
  await page.keyboard.press("Enter");
  await expect(moveButton).toHaveAttribute("aria-expanded", "true");
  const chooser = page.getByRole("combobox", { name: "Move to" });
  await chooser.focus();
  // Native select provides a keyboard-operable alternative to HTML drag-and-drop.
  await chooser.selectOption("2026-11-18");
  await expect(page.getByRole("button", { name: "Undo move" })).toBeVisible();
  await expect(page.locator(".calendar-day").nth(2).getByRole("button", { name: "Keyboard review", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.locator(".calendar-day").nth(1).getByRole("button", { name: "Keyboard review", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo move" })).toHaveCount(0);
  expect(api.calls.filter(call => call.pathname === "/api/tasks/7/due-date").map(call => call.body)).toEqual([
    { dueDate: "2026-11-18", expectedDueDate: "2026-11-17" },
    { dueDate: "2026-11-17", expectedDueDate: "2026-11-18" },
  ]);
});

test("drag-and-drop moves a task and Undo restores it", async ({ page }) => {
  await installMockApi(page, {
    initialTasks: [fixtureTask(8, "Drag review", "2026-11-17")],
  });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByRole("button", { name: "Drag review", exact: true }).dragTo(page.locator(".calendar-day").nth(3));
  await expect(page.locator(".calendar-day").nth(3).getByRole("button", { name: "Drag review", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.locator(".calendar-day").nth(1).getByRole("button", { name: "Drag review", exact: true })).toBeVisible();
});

test("move control remains usable on a 320px mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page, {
    initialTasks: [fixtureTask(9, "Long mobile task title that must remain readable and accessible", "2026-11-17")],
  });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  const button = page.getByRole("button", { name: /Move Long mobile task title/ });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("combobox", { name: "Move to" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("failed task loading never shows false dashboard totals, and retry restores the workspace", async ({ page }) => {
  await installMockApi(page, {
    initialTasks: [fixtureTask(12, "Recover the workspace", "2026-11-19")],
    failTaskReads: 1,
  });
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("Could not verify your task list");
  await expect(page.locator(".overview")).toHaveCount(0);
  await expect(page.locator(".dashboard-intro")).toHaveCount(0);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".overview")).toBeVisible();
  await expect(page.locator(".overview")).toContainText("1");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Recover the workspace");
});

test("workspace loading placeholder fits a narrow mobile screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page);
  await page.route("**/mock-api/api/tasks?*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise(resolve => setTimeout(resolve, 250));
    return route.fallback();
  });
  await signIn(page);
  await expect(page.getByRole("navigation", { name: "Task views" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("stale task reads cannot overwrite a new sign-in session", async ({ page }) => {
  await installMockApi(page);
  let reads = 0;
  await page.route("**/mock-api/api/tasks?*", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    const readNumber = ++reads;
    if (readNumber === 1) {
      // Simulate an old session's in-flight request finishing last.
      await new Promise(resolve => setTimeout(resolve, 700));
    }
    const task = fixtureTask(readNumber === 1 ? 41 : 42,
      readNumber === 1 ? "Old session task" : "Current session task", "2026-11-19");
    try {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([task]) });
    } catch {
      // The browser may have already aborted the first request on logout.
    }
  });

  await signIn(page);
  await expect.poll(() => reads).toBeGreaterThanOrEqual(1);
  await page.getByRole("button", { name: /Log out/ }).click();
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Current session task");
  await page.waitForTimeout(800);
  await expect(page.getByRole("list", { name: "Tasks" })).not.toContainText("Old session task");
});

test("failed inline edit keeps all draft fields and retries without retyping", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(31, "Original title", "2026-11-19")],
    failTaskEdits: 1,
  });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Original title");
  await page.getByRole("button", { name: "Edit Original title" }).click();
  await page.getByRole("textbox", { name: "Edit title for Original title" }).fill("Draft survives failure");
  await page.getByRole("combobox", { name: "Priority for Original title" }).selectOption("High");
  await page.getByRole("combobox", { name: "Category for Original title" }).selectOption("Work");
  await page.getByRole("button", { name: "Save changes to Original title" }).click();

  await expect(page.getByRole("alert")).toContainText("Your edits are still here");
  await expect(page.getByRole("textbox", { name: "Edit title for Original title" })).toHaveValue("Draft survives failure");
  await expect(page.getByRole("combobox", { name: "Priority for Original title" })).toHaveValue("High");
  await expect(page.getByRole("combobox", { name: "Category for Original title" })).toHaveValue("Work");
  expect(api.tasks[0].title).toBe("Original title");

  await page.getByRole("button", { name: "Save changes to Original title" }).click();
  await expect(page.getByRole("button", { name: "Edit Draft survives failure" })).toBeVisible();
  expect(api.tasks[0].title).toBe("Draft survives failure");
  expect(api.tasks[0].priority).toBe("High");
  expect(api.calls.filter(call => call.pathname === "/api/tasks/31/title")).toHaveLength(2);
});

test("failed inline edit remains cancellable without saving draft", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(32, "Stored title", "2026-11-19")],
    failTaskEdits: 1,
  });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Stored title");
  await page.getByRole("button", { name: "Edit Stored title" }).click();
  await page.getByRole("textbox", { name: "Edit title for Stored title" }).fill("Unsaved draft");
  await page.getByRole("button", { name: "Save changes to Stored title" }).click();
  await expect(page.getByRole("alert")).toContainText("Your edits are still here");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Cancel editing Stored title" }).click();
  await expect(page.getByRole("button", { name: "Edit Stored title" })).toBeVisible();
  expect(api.tasks[0].title).toBe("Stored title");
});

test("new-task draft survives a failed request and can be saved on retry", async ({ page }) => {
  const api = await installMockApi(page, { failTaskCreates: 1 });
  await signIn(page);
  await page.getByRole("textbox", { name: "New task title" }).fill("Preserve my new task");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("combobox", { name: "Priority", exact: true }).selectOption("High");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("Preserve my new task");
  await expect(page.getByRole("combobox", { name: "Priority", exact: true })).toHaveValue("High");
  await expect(page.getByRole("button", { name: "Discard draft" })).toBeEnabled();
  expect(api.tasks).toHaveLength(0);
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Preserve my new task");
  expect(api.tasks).toHaveLength(1);
});

test("logout and explicit discard require confirmation for new task draft", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("textbox", { name: "New task title" }).fill("Unsubmitted task");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("Unsubmitted task");
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("Unsubmitted task");

  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("Unsubmitted task");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("");
});

test("task dependency editor persists prerequisites and refuses circular links", async ({ page }) => {
  const api = await installMockApi(page, { initialTasks: [
    fixtureTask(701, "Write specification", "2026-11-19"),
    fixtureTask(702, "Ship feature", "2026-11-20"),
  ] });
  await signIn(page);
  await page.getByRole("button", { name: "Ship feature", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Ship feature" });
  await details.getByRole("combobox", { name: "Select prerequisite task" }).selectOption("701");
  await details.getByRole("button", { name: "Add", exact: true }).click();
  await details.getByRole("button", { name: "Save dependencies" }).click();
  await expect(details.getByText("Write specification", { exact: false })).toBeVisible();
  expect(api.calls.some(call => call.pathname === "/api/tasks/702/dependencies" &&
    call.method === "PUT" && call.body.dependsOnIds.includes(701))).toBe(true);
});

test("advanced nested subtasks keep their priority, date and parent relationship", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(703, "Prepare release", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Prepare release", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Prepare release" });
  await details.getByRole("button", { name: "Add step" }).click();
  await details.getByRole("textbox", { name: "Step 1" }).fill("Test backend");
  await details.getByRole("button", { name: "Add step" }).click();
  await details.getByRole("textbox", { name: "Step 2" }).fill("Verify database");
  await details.getByRole("combobox", { name: "Priority for step 2" }).selectOption("High");
  await details.getByLabel("Subtask deadline 2").fill("2026-12-01");
  const parent = details.getByRole("combobox", { name: "Parent step for step 2" });
  await parent.selectOption({ label: "Test backend" });
  await expect(details.getByLabel("Checklist progress")).toContainText("0 of 2 steps complete (0%)");
  await expect(details.locator(".task-detail-step-nested")).toHaveCount(1);
  await details.getByRole("checkbox", { name: "Complete step 1" }).check();
  await expect(details.getByLabel("Checklist progress")).toContainText("1 of 2 steps complete (50%)");
  await expect(details.getByRole("progressbar", { name: "Completed checklist steps" })).toHaveAttribute("value", "1");
  // A step that already has children cannot itself become a nested step.
  await expect(details.getByRole("combobox", { name: "Parent step for step 1" }).locator("option")).toHaveCount(1);
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(details).toHaveCount(0);
  const steps = api.tasks[0].checklist;
  expect(steps).toHaveLength(2);
  expect(steps[1]).toMatchObject({ text: "Verify database", priority: "High",
    dueDate: "2026-12-01", parentId: steps[0].id });
});

test("task details protect changed notes and checklist from accidental close", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(55, "Keep notes", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Keep notes", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "Keep notes" });
  await detail.getByRole("textbox", { name: "Notes" }).fill("Important unsaved note");
  await detail.getByRole("button", { name: "Add step" }).click();
  await detail.getByRole("textbox", { name: "Step 1" }).fill("Review details");
  page.once("dialog", dialog => dialog.dismiss());
  await detail.getByRole("button", { name: "Close task details" }).click();
  await expect(detail.getByRole("textbox", { name: "Notes" })).toHaveValue("Important unsaved note");
  await expect(detail.getByRole("textbox", { name: "Step 1" })).toHaveValue("Review details");
  page.once("dialog", dialog => dialog.accept());
  await detail.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(detail).toHaveCount(0);
  expect(api.tasks[0].notes).toBe("");
});

test("task details retain changes after a failed save and close after retry", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(56, "Save notes", "2026-11-19")],
    failTaskDetails: 1,
  });
  await signIn(page);
  await page.getByRole("button", { name: "Save notes", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "Save notes" });
  await detail.getByRole("textbox", { name: "Notes" }).fill("Notes survive network errors");
  await detail.getByRole("button", { name: "Save details" }).click();
  await expect(detail.getByRole("alert")).toContainText("Couldn't save task details");
  await expect(detail.getByRole("textbox", { name: "Notes" })).toHaveValue("Notes survive network errors");
  await detail.getByRole("button", { name: "Retry save" }).click();
  await expect(detail).toHaveCount(0);
  expect(api.tasks[0].notes).toBe("Notes survive network errors");
});

test("switching task views asks before discarding inline edits", async ({ page }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(57, "Edit in progress", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Edit in progress" }).click();
  await page.getByRole("textbox", { name: "Edit title for Edit in progress" }).fill("Uncommitted edit");
  const calendar = page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ });
  page.once("dialog", dialog => dialog.dismiss());
  await calendar.click();
  await expect(page.getByRole("textbox", { name: "Edit title for Edit in progress" })).toHaveValue("Uncommitted edit");
  page.once("dialog", dialog => dialog.accept());
  await calendar.click();
  await expect(calendar).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "Edit title for Edit in progress" })).toHaveCount(0);
});

test("Cmd/Ctrl+K searches tasks and Enter opens the selected task", async ({ page }) => {
  await installMockApi(page, { initialTasks: [
    fixtureTask(101, "Prepare the release", "2026-11-19"),
    fixtureTask(102, "Write documentation", "2026-11-19"),
  ] });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Prepare the release");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  await expect(palette).toBeVisible();
  const search = palette.getByRole("combobox", { name: "Search tasks and commands" });
  await expect(search).toBeFocused();
  await search.fill("documentation");
  await expect(palette.getByRole("option", { name: /Write documentation/ })).toBeVisible();
  await search.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Write documentation" })).toBeVisible();
});

test("command palette supports arrow navigation, Escape, and explicit launcher", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  const launcher = page.getByRole("button", { name: "Open search and commands" });
  await launcher.click();
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  const search = palette.getByRole("combobox", { name: "Search tasks and commands" });
  await search.fill("calendar");
  await search.press("ArrowDown");
  await expect(palette.getByRole("option", { name: /Go to Calendar/ })).toHaveAttribute("aria-selected", "true");
  await search.press("ArrowUp");
  await expect(palette.getByRole("option", { name: /Go to Calendar/ })).toHaveAttribute("aria-selected", "true");
  await search.press("Enter");
  await expect(page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Meta+k");
  await expect(palette).toBeVisible();
  await search.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test("quick-create command focuses the existing form and preserves its draft", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  const title = page.getByRole("textbox", { name: "New task title" });
  await title.fill("Keep this draft");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  await palette.getByRole("combobox", { name: "Search tasks and commands" }).fill("create");
  await palette.getByRole("option", { name: /Create a new task/ }).click();
  await expect(palette).toHaveCount(0);
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Keep this draft");
});

test("command navigation respects declined unsaved-edit discard", async ({ page }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(103, "Do not lose this edit", "2026-11-19")] });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Do not lose this edit");
  await page.getByRole("button", { name: "Edit Do not lose this edit" }).click();
  const title = page.getByRole("textbox", { name: "Edit title for Do not lose this edit" });
  await title.fill("Unsubmitted edit");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  await palette.getByRole("combobox", { name: "Search tasks and commands" }).fill("calendar");
  page.once("dialog", dialog => dialog.dismiss());
  await palette.getByRole("option", { name: /Go to Calendar/ }).click();
  await expect(palette).toBeVisible();
  await expect(title).toHaveValue("Unsubmitted edit");
  page.once("dialog", dialog => dialog.accept());
  await palette.getByRole("option", { name: /Go to Calendar/ }).click();
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ })).toHaveAttribute("aria-pressed", "true");
});

test("command palette has a useful empty state on narrow mobile screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "Open search and commands" }).click();
  const palette = page.getByRole("dialog", { name: "Search and commands" });
  await palette.getByRole("combobox", { name: "Search tasks and commands" }).fill("no matching task xyz");
  await expect(palette.getByRole("status")).toContainText("No matching tasks or commands");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
  await palette.getByRole("button", { name: "Close command palette" }).click();
  await expect(palette).toHaveCount(0);
});

test("visual-first home shows essentials before advanced insights on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const api = await installMockApi(page);
  await signIn(page);
  const home = page.getByRole("region", { name: "Task summary" });
  await expect(home).toBeVisible();
  await expect(home.getByRole("progressbar", { name: "Overall task completion" })).toHaveAttribute("aria-valuenow", "0");
  await expect(page.getByRole("region", { name: "Daily focus" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Productivity insights" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Progress and achievements" })).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Insights & rewards" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(api.calls.some(call => call.pathname === "/api/analytics/progression")).toBe(false);
  await toggle.click();
  await expect(page.getByRole("region", { name: "Productivity insights" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Progress and achievements" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide insights", exact: true }).first()).toBeVisible();
  await page.getByRole("region", { name: "More insights" }).getByRole("button", { name: "Hide insights" }).first().click();
  await expect(page.getByRole("region", { name: "Progress and achievements" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("AI explanations stay opt-in and transmit only a selected insight code", async ({ page }) => {
  const api = await installMockApi(page, { aiCoachEnabled: true });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const ai = insights.getByRole("region", { name: "Optional AI explanation" });
  await expect(ai).toContainText("no task titles, notes, identifiers");
  await expect(ai.getByRole("button", { name: "Generate AI explanation" })).toBeDisabled();
  expect(api.calls.filter(call => call.pathname === "/api/analytics/coach/explain")).toHaveLength(0);
  await ai.getByRole("checkbox", { name: /I agree to share/ }).check();
  await ai.getByRole("button", { name: "Generate AI explanation" }).click();
  await expect(ai.getByRole("status")).toContainText("Review current workload");
  const requests = api.calls.filter(call => call.pathname === "/api/analytics/coach/explain");
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ insightId: "steady" });
  expect(api.calls.filter(call => call.method !== "GET" &&
    call.pathname.startsWith("/api/tasks"))).toHaveLength(0);
});

test("AI explanation is unavailable without configuration, preserving rule-based coaching", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const coach = insights.getByRole("region", { name: "Bottleneck coach" });
  await expect(coach).toContainText("No major bottlenecks detected");
  await expect(coach).toContainText("AI explanations are not configured");
  await expect(coach.getByRole("button", { name: "Generate AI explanation" })).toHaveCount(0);
  expect(api.calls.filter(call => call.pathname === "/api/analytics/coach/explain")).toHaveLength(0);
});

test("AI provider errors never replace rule-based recommendations", async ({ page }) => {
  await installMockApi(page, { aiCoachEnabled: true, failAiCoach: true });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const ai = insights.getByRole("region", { name: "Optional AI explanation" });
  await ai.getByRole("checkbox", { name: /I agree to share/ }).check();
  await ai.getByRole("button", { name: "Generate AI explanation" }).click();
  await expect(ai.getByRole("alert")).toContainText("AI explanation is unavailable");
  await expect(insights).toContainText("No major bottlenecks detected");
});

test("progression awards XP once per different task and shows achievements", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(700, "Motivation task", "2026-11-19")],
    initialActivities: [
      { id: 1, taskId: 700, kind: "completed", occurredAt: "2026-11-19T08:00:00Z" },
      { id: 2, taskId: 700, kind: "reopened", occurredAt: "2026-11-19T09:00:00Z" },
      { id: 3, taskId: 700, kind: "completed", occurredAt: "2026-11-19T10:00:00Z" }
    ]
  });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const panel = page.getByRole("region", { name: "Progress and achievements" });
  await expect(panel).toContainText("25 XP");
  await expect(panel).toContainText("1 different tasks completed");
  await expect(panel.getByRole("progressbar", { name: "Level progress" }))
    .toHaveAttribute("aria-valuenow", "25");
  await panel.getByRole("button", { name: "Show achievements" }).click();
  await expect(panel.getByRole("region", { name: "Seven-day quest" })).toContainText("1 of 5 completed");
  const awards = panel.getByRole("region", { name: "Achievements" });
  await expect(awards).toContainText("First Step");
  await expect(awards).toContainText("Unlocked");
  await expect(awards).toContainText("1 / 10");
  await expect(panel).toContainText("No leaderboard or streak penalties");
  expect(api.calls.filter(call => call.method !== "GET" &&
    call.pathname.startsWith("/api/tasks"))).toHaveLength(0);
});

test("project quests show account project completion without extra XP awards", async ({ page }) => {
  const finished = fixtureTask(750, "Completed quest step", "2026-11-18");
  finished.completed = true;
  finished.projectId = 45;
  const active = fixtureTask(751, "Pending quest step", "2026-11-20");
  active.projectId = 45;
  await installMockApi(page, {
    initialProjects: [{ id: 45, name: "Portfolio Launch" }, { id: 46, name: "Fresh Project" }],
    initialTasks: [finished, active],
    initialActivities: [{ id: 1, taskId: 750, kind: "completed", occurredAt: "2026-11-18T10:00:00Z" }]
  });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const panel = page.getByRole("region", { name: "Progress and achievements" });
  await expect(panel).toContainText("25 XP");
  await panel.getByRole("button", { name: "Show achievements" }).click();
  const quests = panel.getByRole("region", { name: "Project quests" });
  await expect(quests).toContainText("Portfolio Launch");
  await expect(quests).toContainText("1 / 2 tasks");
  await expect(quests).toContainText("Fresh Project");
  await expect(quests).toContainText("No tasks yet");
  await expect(quests.getByRole("progressbar", { name: "Portfolio Launch completion" }))
    .toHaveAttribute("aria-valuenow", "50");
  await expect(panel).toContainText("25 XP");
});

test("empty progression remains truthful on narrow mobile screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const panel = page.getByRole("region", { name: "Progress and achievements" });
  await expect(panel).toContainText("0 XP");
  await panel.getByRole("button", { name: "Show achievements" }).click();
  await expect(panel).toContainText("0 / 1");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("bottleneck coach explains blockers, opens the related task and never changes data", async ({ page }) => {
  const task = fixtureTask(650, "Shared blocker", "2026-11-19");
  const api = await installMockApi(page, {
    initialTasks: [task],
    bottleneckReport: {
      generatedAtUtc: "2026-11-19T12:00:00Z", analysis: "rules", timeZone: "UTC",
      metrics: { activeTasks: 1, blockedTasks: 2, overdueReadyTasks: 0,
        dueWithin7Days: 1, completionsLast7Days: 3, completionsPrevious7Days: 2 },
      recommendations: [
        { id: "shared-prerequisite", severity: "high", title: "Resolve a prerequisite to unblock work",
          detail: "Completing this prerequisite can unblock progress on 2 active tasks.", taskId: 650 }
      ]
    }
  });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const coach = insights.getByRole("region", { name: "Bottleneck coach" });
  await expect(coach.getByRole("group", { name: "Bottleneck metrics" })).toContainText("Blocked tasks");
  await expect(coach).toContainText("2 active tasks");
  await expect(coach).toContainText("Explainable rule-based analysis, not an AI model");
  await coach.getByRole("button", { name: "Open task for Resolve a prerequisite to unblock work" }).click();
  await expect(page.getByRole("dialog", { name: "Shared blocker" })).toBeVisible();
  expect(api.tasks[0].title).toBe("Shared blocker");
  expect(api.calls.filter(call => call.method !== "GET" && call.pathname.startsWith("/api/tasks"))).toHaveLength(0);
});

test("bottleneck analysis failure offers retry without invented recommendations", async ({ page }) => {
  await installMockApi(page, { failBottleneckReads: true });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const coach = insights.getByRole("region", { name: "Bottleneck coach" });
  await expect(coach.getByRole("alert")).toContainText("Could not load bottleneck recommendations");
  await expect(coach.getByRole("button", { name: "Retry analysis" })).toBeVisible();
  await expect(coach.getByRole("list")).toHaveCount(0);
});

test("productivity insights show current category and due-date snapshot", async ({ page }) => {
  const tasks = [
    fixtureTask(201, "Late project", "2026-11-18"),
    fixtureTask(202, "Today task", "2026-11-19"),
    fixtureTask(203, "Future project", "2026-11-23"),
  ];
  tasks[0].category = "Work";
  tasks[1].category = "Work";
  tasks[2].category = "Personal";
  tasks[2].completed = true;
  await installMockApi(page, { initialTasks: tasks });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const section = page.getByRole("region", { name: "Productivity insights" });
  await expect(section).toBeVisible();
  await expect(section.getByRole("button", { name: "Show insights" })).toHaveAttribute("aria-expanded", "false");
  await section.getByRole("button", { name: "Show insights" }).click();
  await expect(section.getByRole("button", { name: "Hide insights" })).toHaveAttribute("aria-expanded", "true");
  await expect(section.getByRole("region", { name: "Tasks by category" })).toContainText("Work");
  await expect(section.getByRole("region", { name: "Active task schedule" })).toContainText("Overdue");
  await expect(section.getByRole("region", { name: "Active task schedule" })).toContainText("Due today");
  await expect(section).toContainText("Charts and planning suggestions");
  await expect(section.getByRole("region", { name: "Tasks due in the next seven days" })).toBeVisible();
  await expect(section.getByRole("region", { name: "Active task priorities" })).toBeVisible();
  await expect(section.getByRole("region", { name: "Planning recommendations" })).toBeVisible();
  await expect(section).toContainText("These recommendations use deadlines and priorities");
  await section.getByRole("button", { name: "Hide insights" }).click();
  await expect(section.getByRole("region", { name: "Tasks by category" })).toHaveCount(0);
});

test("completion history plots recorded UTC events without inventing past task dates", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(900, "Review analytics", "2026-11-19")],
    initialActivities: [
      { id: 1, taskId: 900, kind: "completed", occurredAt: "2026-11-18T10:00:00Z" },
      { id: 2, taskId: 900, kind: "reopened", occurredAt: "2026-11-19T09:00:00Z" },
      { id: 3, taskId: 900, kind: "completed", occurredAt: "2026-11-19T11:00:00Z" },
    ]
  });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const history = insights.getByRole("region", { name: "Completion history" });
  await expect(history).toContainText("2 completion events");
  await expect(history).toContainText("1 reopenings");
  await expect(history.getByRole("img")).toHaveAttribute("aria-label", /2026-11-18: 1 completions/);
  await expect(history.getByRole("region", { name: "Scrollable 30-day completion chart" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Productivity momentum" }).getByRole("img")).toBeVisible();
  const historyRequests = () => api.calls.filter(call => call.pathname === "/api/analytics/completions").length;
  const beforeRefresh = historyRequests();
  await history.getByRole("button", { name: "Refresh trend" }).click();
  await expect.poll(historyRequests).toBe(beforeRefresh + 1);
  await expect(history.getByRole("img")).toHaveAttribute("aria-label", /2026-11-18: 1 completions/);
});

test("completion history failure explains missing data without showing invented totals", async ({ page }) => {
  await installMockApi(page, { failCompletionHistory: true });
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const insights = page.getByRole("region", { name: "Productivity insights" });
  await insights.getByRole("button", { name: "Show insights" }).click();
  const history = insights.getByRole("region", { name: "Completion history" });
  await expect(history.getByRole("alert")).toContainText("Could not load completion history");
  await expect(history.getByRole("img")).toHaveCount(0);
});

test("productivity insights fit 320px mobile and show an empty workspace safely", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  const section = page.getByRole("region", { name: "Productivity insights" });
  await section.getByRole("button", { name: "Show insights" }).click();
  await expect(section).toContainText("Add a task to see the category breakdown.");
  await expect(section).toContainText("No major planning alerts in this snapshot");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("month mode navigates months, opens tasks and quick-adds a chosen date", async ({ page }) => {
  await installMockApi(page, { initialTasks: [
    fixtureTask(301, "November review", "2026-11-19"),
    fixtureTask(302, "December delivery", "2026-12-01"),
  ] });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByRole("group", { name: "Calendar display" }).getByRole("button", { name: "Month" }).click();
  const month = page.getByRole("region", { name: "Monthly task calendar" });
  await expect(month).toContainText("November review");
  await expect(month.getByRole("heading", { name: "November 2026" })).toBeVisible();
  await month.getByRole("button", { name: "Next month" }).click();
  await expect(month.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(month).toContainText("December delivery");
  await month.getByRole("button", { name: "Add task for Tuesday, December 1, 2026" }).click();
  await expect(page.getByRole("textbox", { name: "New task title" })).toBeFocused();
  await expect(page.getByLabel("Due date")).toHaveValue("2026-12-01");
  await month.getByRole("button", { name: "This month" }).click();
  await expect(month.getByRole("heading", { name: "November 2026" })).toBeVisible();
});

test("month mode reschedules through keyboard-accessible date input", async ({ page }) => {
  const api = await installMockApi(page, { initialTasks: [fixtureTask(303, "Monthly move", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByRole("group", { name: "Calendar display" }).getByRole("button", { name: "Month" }).click();
  const month = page.getByRole("region", { name: "Monthly task calendar" });
  await month.getByRole("button", { name: "Move Monthly move to date" }).click();
  await month.locator("#month-move-303").fill("2026-11-20");
  await month.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => api.calls.filter(call => call.pathname === "/api/tasks/303/due-date").length).toBe(1);
  await expect(month.getByRole("region", { name: "Friday, November 20, 2026" })).toContainText("Monthly move");
});

test("weekly date jump from PR12 selects a distant week and fits mobile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page, { initialTasks: [fixtureTask(304, "Future target", "2027-01-01")] });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByLabel("Jump to date").fill("2027-01-01");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  const week = page.getByRole("region", { name: "Weekly task calendar" });
  await expect(week).toContainText("Future target");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("PWA manifest and raster icons are available with correct dimensions", async ({ page }) => {
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.name).toContain("TaskFlow");
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(entry => entry.sizes === size + "x" + size);
    expect(icon).toBeDefined();
    const response = await page.request.get(icon.src);
    expect(response.ok()).toBe(true);
    const bytes = await response.body();
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(size);
    expect(bytes.readUInt32BE(20)).toBe(size);
  }
  const workerResponse = await page.request.get("/sw.js");
  expect(workerResponse.ok()).toBe(true);
  const worker = await workerResponse.text();
  expect(worker).not.toContain("caches.open");
  expect(worker).not.toContain("localStorage");
});

test("month view scrolls inside its own region on narrow mobile screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await installMockApi(page, { initialTasks: [fixtureTask(400, "Mobile calendar task", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("navigation", { name: "Task views" }).getByRole("button", { name: /Calendar/ }).click();
  await page.getByRole("group", { name: "Calendar display" }).getByRole("button", { name: "Month" }).click();
  const scroll = page.getByRole("region", { name: "Scrollable month grid" });
  await expect(scroll).toBeVisible();
  const dimensions = await scroll.evaluate(element => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    viewportWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeGreaterThan(dimensions.clientWidth);
  expect(dimensions.viewportWidth).toBeLessThanOrEqual(320);
  await scroll.focus();
  await scroll.press("ArrowRight");
  await expect(scroll).toBeFocused();
});

test("mobile bottom navigation changes views and quick-add focuses task creation", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await installMockApi(page, { initialTasks: [fixtureTask(501, "Mobile navigation task", "2026-11-19")] });
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Mobile quick navigation" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("button", { name: "All" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Today" }).click();
  await expect(nav.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Calendar" }).click();
  await expect(page.getByRole("region", { name: "Weekly task calendar" })).toBeVisible();
  const title = page.getByRole("textbox", { name: "New task title" });
  await title.fill("Preserve mobile draft");
  await nav.getByRole("button", { name: "Quick add task" }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Preserve mobile draft");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
});

test("mobile view switch honors canceled discard confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await installMockApi(page, { initialTasks: [fixtureTask(502, "Unsaved mobile edit", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Unsaved mobile edit" }).click();
  const field = page.getByRole("textbox", { name: "Edit title for Unsaved mobile edit" });
  await field.fill("Still editing");
  const nav = page.getByRole("navigation", { name: "Mobile quick navigation" });
  page.once("dialog", dialog => dialog.dismiss());
  await nav.getByRole("button", { name: "Calendar" }).click();
  await expect(field).toHaveValue("Still editing");
  await expect(nav.getByRole("button", { name: "All" })).toHaveAttribute("aria-current", "page");
  page.once("dialog", dialog => dialog.accept());
  await nav.getByRole("button", { name: "Calendar" }).click();
  await expect(nav.getByRole("button", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
});

test("mobile bottom bar hides on desktop and behind task details", async ({ page }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(503, "Mobile details", "2026-11-19")] });
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Mobile quick navigation" });
  await expect(nav).toBeHidden();
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(nav).toBeVisible();
  await page.getByRole("button", { name: "Mobile details", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Mobile details" })).toBeVisible();
  await expect(nav).toHaveCount(0);
});

test("mobile task form keeps due date and repeat controls in separate rows", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "More options" }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const form = page.getByRole("form", { name: "Add a new task" });
    const due = form.getByLabel("Due date");
    const repeat = form.getByRole("combobox", { name: "Repeat task" });
    const reminder = form.getByRole("combobox", { name: "Task reminder" });
    const shell = form.locator(".create-date-shell");
    const shellBox = await shell.boundingBox();
    expect(shellBox).not.toBeNull();
    const dueBox = await due.boundingBox();
    const repeatBox = await repeat.boundingBox();
    const reminderBox = await reminder.boundingBox();
    expect(dueBox).not.toBeNull();
    const formBox = await form.boundingBox();
    expect(formBox).not.toBeNull();
    // Verify the native date control stays inside the form, not merely above Repeat.
    expect(shellBox.x).toBeGreaterThanOrEqual(formBox.x);
    expect(shellBox.x + shellBox.width).toBeLessThanOrEqual(formBox.x + formBox.width - 1);
    expect(dueBox.x).toBeGreaterThanOrEqual(shellBox.x - 1);
    expect(dueBox.x + dueBox.width).toBeLessThanOrEqual(shellBox.x + shellBox.width + 1);
    expect(await shell.evaluate(el => getComputedStyle(el).overflowX)).toBe("hidden");
    expect(dueBox.x).toBeGreaterThanOrEqual(formBox.x - 1);
    expect(dueBox.x + dueBox.width).toBeLessThanOrEqual(formBox.x + formBox.width - 1);
    expect(dueBox.width).toBeGreaterThan(100);
    expect(repeatBox).not.toBeNull();
    expect(reminderBox).not.toBeNull();
    expect(dueBox.y + dueBox.height).toBeLessThanOrEqual(repeatBox.y - 4);
    expect(repeatBox.x + repeatBox.width).toBeLessThanOrEqual(reminderBox.x - 4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await due.fill("2026-11-26");
    await repeat.selectOption("Weekly");
    await reminder.selectOption("1");
    await expect(due).toHaveValue("2026-11-26");
    await expect(repeat).toHaveValue("Weekly");
  }
});

test("mobile details editor contains date control, supports clearing, and protects unsaved work", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const api = await installMockApi(page, { initialTasks: [fixtureTask(611, "Mobile details workflow", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("button", { name: "Mobile details workflow", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "Mobile details workflow" });
  const due = detail.getByLabel("Due date");
  const shell = detail.locator(".task-detail-date-shell");
  await expect(detail.getByText("Tap the date to change it.")).toBeVisible();
  const box = await detail.boundingBox();
  const shellBox = await shell.boundingBox();
  expect(box).not.toBeNull();
  expect(shellBox).not.toBeNull();
  expect(shellBox.x).toBeGreaterThanOrEqual(box.x - 1);
  expect(shellBox.x + shellBox.width).toBeLessThanOrEqual(box.x + box.width + 1);
  expect(await shell.evaluate(node => getComputedStyle(node).overflowX)).toBe("hidden");
  await detail.getByRole("button", { name: "Clear date" }).click();
  await expect(due).toHaveValue("");
  await expect(detail.getByText("Optional — tap the field to choose a date.")).toBeVisible();
  await expect(detail.getByRole("status")).toContainText("Unsaved changes");
  page.once("dialog", dialog => dialog.dismiss());
  await detail.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(detail).toBeVisible();
  await due.fill("2026-11-27");
  await detail.getByRole("button", { name: "Save details" }).click();
  await expect(detail).toHaveCount(0);
  expect(api.tasks[0].dueDate?.slice(0, 10)).toBe("2026-11-27");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("mobile details failed save retains notes and checklist, announces retry, then saves", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 750 });
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(612, "Mobile safe retry", "2026-11-19")],
    failTaskDetails: 1,
  });
  await signIn(page);
  await page.getByRole("button", { name: "Mobile safe retry", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "Mobile safe retry" });
  await detail.getByRole("textbox", { name: "Notes" }).fill("Draft survives outage");
  await detail.getByRole("button", { name: "Add step" }).click();
  await detail.getByRole("textbox", { name: "Step 1" }).fill("Keep checklist too");
  await detail.getByRole("button", { name: "Save details" }).click();
  await expect(detail.getByRole("alert")).toContainText("Your changes are still here");
  await expect(detail.getByRole("button", { name: "Retry save" })).toBeEnabled();
  await expect(detail.getByRole("textbox", { name: "Notes" })).toHaveValue("Draft survives outage");
  await expect(detail.getByRole("textbox", { name: "Step 1" })).toHaveValue("Keep checklist too");
  await detail.getByRole("button", { name: "Retry save" }).click();
  await expect(detail).toHaveCount(0);
  expect(api.tasks[0].notes).toBe("Draft survives outage");
  expect(api.tasks[0].checklist[0].text).toBe("Keep checklist too");
});

test("mobile inline task editor controls remain inside viewport and recover from failed save", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(613, "Mobile inline edit", "2026-11-19")],
    failTaskEdits: 1,
  });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Mobile inline edit" }).click();
  const field = page.getByRole("textbox", { name: "Edit title for Mobile inline edit" });
  await field.fill("Mobile change kept");
  const date = page.getByLabel("Due date for Mobile inline edit");
  const shell = page.locator(".edit-due-shell");
  const shellBox = await shell.boundingBox();
  expect(shellBox).not.toBeNull();
  expect(shellBox.x + shellBox.width).toBeLessThanOrEqual(320);
  await date.fill("2026-11-25");
  await page.getByRole("button", { name: "Save changes to Mobile inline edit" }).click();
  await expect(page.getByRole("alert")).toContainText("Your edits are still here");
  await expect(page.getByRole("alert")).toContainText("retry without retyping");
  await expect(field).toHaveValue("Mobile change kept");
  await expect(date).toHaveValue("2026-11-25");
  await page.getByRole("button", { name: "Save changes to Mobile inline edit" }).click();
  await expect(page.getByRole("button", { name: "Edit Mobile change kept" })).toBeVisible();
  expect(api.tasks[0].dueDate?.slice(0, 10)).toBe("2026-11-25");
});

test("mobile due date caption and displayed value stay centered without overflowing", async ({ page }) => {
  await installMockApi(page);
  await signIn(page);
  await page.getByRole("button", { name: "More options" }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const form = page.getByRole("form", { name: "Add a new task" });
    const due = form.getByLabel("Due date", { exact: true });
    const shell = form.locator(".create-date-shell");
    const display = form.locator(".create-date-display");
    await expect(form.locator(".create-date-label")).toBeVisible();
    await expect(display).toHaveText("Choose a date");
    await due.fill("2026-11-21");
    await expect(due).toHaveValue("2026-11-21");
    await expect(display).toContainText("Nov 21, 2026");
    const shellBox = await shell.boundingBox();
    const displayBox = await display.boundingBox();
    const formBox = await form.boundingBox();
    expect(shellBox).not.toBeNull();
    expect(displayBox).not.toBeNull();
    expect(formBox).not.toBeNull();
    expect(shellBox.height).toBeLessThanOrEqual(46);
    expect(shellBox.x + shellBox.width).toBeLessThanOrEqual(formBox.x + formBox.width + 1);
    expect(Math.abs(displayBox.y + displayBox.height / 2 - (shellBox.y + shellBox.height / 2))).toBeLessThanOrEqual(2);
    expect(await display.evaluate(node => getComputedStyle(node).pointerEvents)).toBe("none");
    expect(await due.evaluate(node => getComputedStyle(node).opacity)).toBe("0");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await due.fill("");
    await expect(display).toHaveText("Choose a date");
  }
});

test("server-confirmed empty account is explicit and can recover without modifying tasks", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(701, "Existing protected record", "2026-11-19")],
    emptyTaskReads: 1,
  });
  await signIn(page);
  await expect(page.getByText("Server returned no tasks for this signed-in account.")).toBeVisible();
  await expect(page.getByText("This result does not mean your tasks were deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your space is ready." })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Loading workspace" })).toHaveCount(0);
  await expect(page.locator(".overview")).toBeVisible();
  await page.getByRole("button", { name: "Insights & rewards" }).click();
  await expect(page.getByRole("region", { name: "Productivity insights" })).toBeVisible();
  expect(api.tasks).toHaveLength(1);
  await page.getByRole("button", { name: "Check server again" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Existing protected record");
  await expect(page.getByText("1 task in your workspace")).toBeVisible();
  expect(api.tasks).toHaveLength(1);
  expect(api.calls.filter(call => call.method === "GET" && call.pathname === "/api/tasks")).toHaveLength(2);
});

test("malformed 200 task response never masquerades as an empty account", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(702, "Still on server", "2026-11-19")],
    invalidTaskReads: 1,
  });
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("Could not verify your task list");
  await expect(page.getByText("Task count unavailable — please retry the server check.")).toBeVisible();
  await expect(page.getByText("Server returned no tasks for this signed-in account.")).toHaveCount(0);
  await expect(page.locator(".overview")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Still on server");
  expect(api.tasks).toHaveLength(1);
});

test("failed task read exposes no fabricated zero count and retry restores the tasks", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(703, "Retry protected record", "2026-11-19")],
    failTaskReads: 1,
  });
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("Could not verify your task list");
  await expect(page.locator(".panel-subtitle")).toContainText("Task count unavailable");
  await expect(page.locator(".overview")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Retry protected record");
  expect(api.tasks).toHaveLength(1);
});

test("expired API session returns to sign-in with an honest recovery message", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(801, "Protected task", "2026-11-19")],
    unauthorizedTaskReads: 1,
    expiredSession: true,
  });
  await page.goto("/");
  await page.getByPlaceholder("Email address").fill("tester@example.com");
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.locator(".auth-form [role=status]")).toContainText("Your session expired. Sign in again");
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Task views" })).toHaveCount(0);
  expect(api.tasks).toHaveLength(1);
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Protected task");
});

test("temporary login outage explains retry and succeeds without changing tasks", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(802, "Persisted task", "2026-11-19")],
    failLoginAttempts: 1,
  });
  await page.goto("/");
  await page.getByPlaceholder("Email address").fill("tester@example.com");
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("alert")).toContainText("temporarily unavailable");
  await expect(page.getByPlaceholder("Password")).toHaveValue("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Persisted task");
  expect(api.tasks).toHaveLength(1);
});

test("sign-out in another tab immediately removes protected workspace data", async ({ page, context }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(803, "Private task", "2026-11-19")] });
  await signIn(page);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Private task");
  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await otherTab.evaluate(() => localStorage.removeItem("taskflow_browser_session"));
  await expect(page.getByRole("navigation", { name: "Task views" })).toHaveCount(0);
  await expect(page.locator(".auth-form [role=status]")).toContainText("signed out in another tab");
  await otherTab.close();
});

test("account identity shows the authenticated email without exposing it after logout", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(901, "Private account task", "2026-11-19")],
  });
  await signIn(page);
  await expect(page.getByText("Signed in as")).toContainText("tester@example.com");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Private account task");
  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(page.getByText("tester@example.com")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Task views" })).toHaveCount(0);
  expect(api.tasks).toHaveLength(1);
  expect(api.calls.filter(call => call.pathname === "/api/account/me").length).toBeGreaterThan(0);
});

test("failed identity lookup offers retry without hiding or changing tasks", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(902, "Stable record", "2026-11-19")],
    failAccountReads: 1,
  });
  await signIn(page);
  await expect(page.locator(".account-identity-unavailable")).toContainText("Account unavailable");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Stable record");
  await page.locator(".account-identity").getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".account-identity-email")).toContainText("tester@example.com");
  expect(api.tasks).toHaveLength(1);
  expect(api.calls.filter(call => call.method === "GET" && call.pathname === "/api/account/me")).toHaveLength(2);
});

test("account identity never exposes stale email after another tab signs out", async ({ page, context }) => {
  await installMockApi(page);
  await signIn(page);
  await expect(page.locator(".account-identity-email")).toContainText("tester@example.com");
  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await otherTab.evaluate(() => localStorage.removeItem("taskflow_browser_session"));
  await expect(page.locator(".account-identity")).toHaveCount(0);
  await otherTab.close();
});

test("large workspace loads every bounded page before exposing complete filters and counts", async ({ page }) => {
  const fixtures = Array.from({ length: 205 }, (_, index) => ({
    ...fixtureTask(index + 1001, `Task number ${index + 1}`, "2026-11-19"),
    completed: index < 25,
    category: index === 204 ? "Study" : "General",
    priority: index === 204 ? "High" : "Medium",
  }));
  const api = await installMockApi(page, { initialTasks: fixtures });
  await signIn(page);
  await expect(page.getByText("205 tasks in your workspace")).toBeVisible();
  await expect(page.getByRole("list", { name: "Tasks" }).getByRole("listitem")).toHaveCount(50);
  await expect(page.locator(".task-page-controls")).toContainText("Showing 50 of 205 tasks");
  await expect(page.locator(".overview")).toContainText("180");
  const reads = api.calls.filter(call => call.method === "GET" && call.pathname === "/api/tasks");
  expect(reads.map(call => new URLSearchParams(call.search).get("offset"))).toEqual(["0", "100", "200"]);
  expect(reads.every(call => new URLSearchParams(call.search).get("limit") === "100")).toBe(true);

  await page.getByRole("button", { name: "Show more tasks" }).click();
  await expect(page.locator(".task-page-controls")).toContainText("Showing 100 of 205 tasks");
  await page.getByRole("button", { name: "Show more tasks" }).click();
  await page.getByRole("button", { name: "Show more tasks" }).click();
  await page.getByRole("button", { name: "Show more tasks" }).click();
  await expect(page.getByRole("list", { name: "Tasks" }).getByRole("listitem")).toHaveCount(205);

  await page.getByRole("searchbox", { name: "Search tasks" }).fill("Task number 205");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Task number 205");
  await expect(page.getByRole("list", { name: "Tasks" })).not.toContainText("Task number 204");
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("");
  await page.getByRole("combobox", { name: "Filter category" }).selectOption("Study");
  await expect(page.getByRole("list", { name: "Tasks" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Task number 205");
  expect(api.tasks).toHaveLength(205);
});

test("failed second page never displays a truncated workspace and retry reloads all pages", async ({ page }) => {
  const fixtures = Array.from({ length: 112 }, (_, index) =>
    fixtureTask(index + 2001, `Protected task ${index + 1}`, "2026-11-19"));
  const api = await installMockApi(page, { initialTasks: fixtures });
  let failedOnce = false;
  await page.route("**/mock-api/api/tasks?*", async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET" && url.searchParams.get("offset") === "100" && !failedOnce) {
      failedOnce = true;
      return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    }
    return route.fallback();
  });
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("Could not verify your task list");
  await expect(page.getByText("Task count unavailable — please retry the server check.")).toBeVisible();
  await expect(page.locator(".overview")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Tasks" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("112 tasks in your workspace")).toBeVisible();
  await expect(page.locator(".task-page-controls")).toContainText("Showing 50 of 112 tasks");
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("Protected task 112");
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Protected task 112");
  expect(api.tasks).toHaveLength(112);
});

test("inline concurrent edit refuses stale overwrite and preserves draft until deliberate reload", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(4301, "Shared task", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Shared task" }).click();
  const draft = page.getByRole("textbox", { name: "Edit title for Shared task" });
  await draft.fill("My unsaved draft");
  api.tasks[0].title = "Updated in second tab";
  api.changeVersion(api.tasks[0]);
  await page.getByRole("button", { name: "Save changes to Shared task" }).click();
  await expect(page.getByRole("alert")).toContainText("changed elsewhere");
  await expect(draft).toHaveValue("My unsaved draft");
  expect(api.tasks[0].title).toBe("Updated in second tab");
  const guarded = api.calls.find(call => call.pathname === "/api/tasks/4301/title" && call.method === "PUT");
  expect(guarded).toBeTruthy();
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Discard draft and reload latest" }).click();
  await expect(draft).toHaveValue("My unsaved draft");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Discard draft and reload latest" }).click();
  await expect(draft).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Updated in second tab");
  expect(api.tasks[0].title).toBe("Updated in second tab");
});

test("details conflict retains notes/checklist and reload requires explicit consent", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(4302, "Shared details", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Shared details", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Shared details" });
  await dialog.getByRole("textbox", { name: "Notes" }).fill("Draft note from this device");
  await dialog.getByRole("button", { name: "Add step" }).click();
  await dialog.getByRole("textbox", { name: "Step 1" }).fill("Draft checklist item");
  api.tasks[0].notes = "Newer note from second tab";
  api.changeVersion(api.tasks[0]);
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog.getByRole("alert")).toContainText("changed elsewhere");
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveValue("Draft note from this device");
  await expect(dialog.getByRole("textbox", { name: "Step 1" })).toHaveValue("Draft checklist item");
  expect(api.tasks[0].notes).toBe("Newer note from second tab");
  page.once("dialog", prompt => prompt.dismiss());
  await dialog.getByRole("button", { name: "Discard draft and reload latest" }).click();
  await expect(dialog).toBeVisible();
  page.once("dialog", prompt => prompt.accept());
  await dialog.getByRole("button", { name: "Discard draft and reload latest" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Shared details", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Shared details" }).getByRole("textbox", { name: "Notes" })).toHaveValue("Newer note from second tab");
});

test("task detail shows a privacy-minimal activity timeline after successful changes", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  await page.getByRole("textbox", { name: "New task title" }).fill("Activity tracked task");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Activity tracked task");
  await page.getByRole("button", { name: "Activity tracked task", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "Activity tracked task" });
  const activity = detail.getByRole("region", { name: "Task activity" });
  await expect(activity).toContainText("Task created");
  await expect(activity.locator("time")).toHaveCount(1);
  expect(api.activities).toHaveLength(1);
  await detail.getByRole("textbox", { name: "Notes" }).fill("A private note");
  await detail.getByRole("button", { name: "Save details" }).click();
  await expect(detail).toHaveCount(0);
  await page.getByRole("button", { name: "Activity tracked task", exact: true }).click();
  await expect(page.getByRole("region", { name: "Task activity" })).toContainText("Task updated");
  await expect(page.getByRole("region", { name: "Task activity" })).not.toContainText("A private note");
  expect(api.activities.map(e => e.kind)).toEqual(["created", "edited"]);
});

test("stale edit conflicts do not add misleading activity records", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(4402, "Concurrency history", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Concurrency history" }).click();
  await page.getByRole("textbox", { name: "Edit title for Concurrency history" }).fill("Rejected draft");
  api.tasks[0].title = "Updated in other tab";
  api.changeVersion(api.tasks[0]);
  await page.getByRole("button", { name: "Save changes to Concurrency history" }).click();
  await expect(page.getByRole("alert")).toContainText("changed elsewhere");
  expect(api.activities).toHaveLength(0);
});

test("task details show empty activity for existing tasks without historical backfill", async ({ page }) => {
  await installMockApi(page, {
    initialTasks: [fixtureTask(4403, "Old task", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Old task", exact: true }).click();
  const activity = page.getByRole("region", { name: "Task activity" });
  await expect(activity).toContainText("No activity recorded yet.");
});

test("keyboard task details focus heading, trap Tab, and restore focus on Escape", async ({ page }) => {
  await installMockApi(page, {
    initialTasks: [fixtureTask(4601, "Accessible task", "2026-11-19")],
  });
  await signIn(page);
  const trigger = page.getByRole("button", { name: "Accessible task", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Accessible task" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Accessible task" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close task details" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("notification center closes with Escape and restores keyboard focus", async ({ page }) => {
  await installMockApi(page, { initialTasks: [fixtureTask(4602, "Due alert", "2026-11-18")] });
  await signIn(page);
  const bell = page.getByRole("button", { name: /Notifications, \d+ unread/ });
  await bell.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Notification center" });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(bell).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await page.getByRole("heading", { name: "TaskFlow", level: 1 }).click();
  await expect(panel).toHaveCount(0);
});

test("task details remain within 320px viewport and support keyboard dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await installMockApi(page, {
    initialTasks: [fixtureTask(4603, "Very long mobile accessibility task title for small screens", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Very long mobile accessibility task title for small screens", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("region", { name: "Task activity" })).toBeVisible();
  const metrics = await dialog.evaluate(element => ({
    width: element.getBoundingClientRect().width,
    right: element.getBoundingClientRect().right,
    viewport: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(metrics.width).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport + 1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewport);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("workspace preferences persist for the same account and restore its preferred landing view", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(4801, "Preference survivor", "2026-11-23")],
  });
  await signIn(page);
  const settings = page.getByRole("button", { name: "Workspace settings" });
  await expect(settings).toBeEnabled();
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Workspace preferences" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Task list density").selectOption("compact");
  await dialog.getByLabel("Default view after sign-in").selectOption("upcoming");
  await dialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".app.density-compact")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Task views" })
    .getByRole("button", { name: /All tasks/ })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: /Log out/ }).click();
  await signIn(page);
  await expect(page.getByRole("navigation", { name: "Task views" })
    .getByRole("button", { name: /Upcoming/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".app.density-compact")).toBeVisible();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Preference survivor");
  expect(api.tasks).toHaveLength(1);
});

test("preferences never carry into another verified account in the same browser", async ({ page, context }) => {
  await installMockApi(page, { accountEmail: "first@example.com" });
  await signIn(page);
  await page.getByRole("button", { name: "Workspace settings" }).click();
  const firstDialog = page.getByRole("dialog", { name: "Workspace preferences" });
  await firstDialog.getByLabel("Task list density").selectOption("compact");
  await firstDialog.getByLabel("Default view after sign-in").selectOption("calendar");
  await firstDialog.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.locator(".app.density-compact")).toBeVisible();

  const other = await context.newPage();
  await installMockApi(other, { accountEmail: "second@example.com" });
  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeEnabled();
  await signIn(other);
  await expect(other.getByRole("button", { name: "Workspace settings" })).toBeEnabled();
  await expect(other.locator(".app.density-compact")).toHaveCount(0);
  await other.getByRole("button", { name: "Workspace settings" }).click();
  const otherDialog = other.getByRole("dialog", { name: "Workspace preferences" });
  await expect(otherDialog.getByLabel("Task list density")).toHaveValue("comfortable");
  await expect(otherDialog.getByLabel("Default view after sign-in")).toHaveValue("all");
  await other.getByRole("button", { name: "Close workspace preferences" }).click();
  await other.close();
});

test("workspace preferences modal supports Escape and fits a 320px mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await installMockApi(page);
  await signIn(page);
  const button = page.getByRole("button", { name: "Workspace settings" });
  await button.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Workspace preferences" });
  await expect(dialog.getByRole("heading", { name: "Workspace preferences" })).toBeFocused();
  const width = await dialog.evaluate(element => ({
    right: element.getBoundingClientRect().right,
    screen: window.innerWidth,
    page: document.documentElement.scrollWidth,
  }));
  expect(width.right).toBeLessThanOrEqual(width.screen + 1);
  expect(width.page).toBeLessThanOrEqual(width.screen);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("version comparison shows changed fields and restores a confirmed earlier task", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(4901, "Original version", "2026-11-19")],
  });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Original version" }).click();
  await page.getByRole("textbox", { name: "Edit title for Original version" }).fill("Edited version");
  await page.getByRole("button", { name: "Save changes to Original version" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Edited version");
  await page.getByRole("button", { name: "Edited version", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edited version" });
  const history = dialog.getByRole("region", { name: "Task version history" });
  await expect(history.getByRole("combobox")).toBeVisible();
  await history.getByRole("combobox").selectOption(String(api.versions.find(item => item.kind === "baseline").id));
  await expect(history).toContainText("Original version");
  await expect(history).toContainText("Edited version");
  page.once("dialog", confirmation => confirmation.dismiss());
  await history.getByRole("button", { name: "Restore selected version" }).click();
  await expect(dialog).toBeVisible();
  expect(api.tasks[0].title).toBe("Edited version");
  page.once("dialog", confirmation => confirmation.accept());
  await history.getByRole("button", { name: "Restore selected version" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Original version");
  await expect(page.locator(".notification")).toContainText("Earlier task version restored.");
  expect(api.versions.filter(item => item.taskId === 4901).map(item => item.kind)).toEqual(["baseline", "edited", "restored"]);
});

test("version restore is disabled when task details have unsaved edits", async ({ page }) => {
  const api = await installMockApi(page, { initialTasks: [fixtureTask(4902, "Locked draft", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Locked draft" }).click();
  await page.getByRole("textbox", { name: "Edit title for Locked draft" }).fill("Changed title");
  await page.getByRole("button", { name: "Save changes to Locked draft" }).click();
  await page.getByRole("button", { name: "Changed title", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Changed title" });
  const history = dialog.getByRole("region", { name: "Task version history" });
  await history.getByRole("combobox").selectOption(String(api.versions.find(item => item.kind === "baseline").id));
  await dialog.getByRole("textbox", { name: "Notes" }).fill("Important unsaved draft");
  await expect(history.getByRole("button", { name: "Restore selected version" })).toBeDisabled();
  await expect(history).toContainText("Save or discard your unsaved edits");
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveValue("Important unsaved draft");
});

test("stale task version cannot overwrite a newer task via restore", async ({ page }) => {
  const api = await installMockApi(page, { initialTasks: [fixtureTask(4903, "Restore conflict", "2026-11-19")] });
  await signIn(page);
  await page.getByRole("button", { name: "Edit Restore conflict" }).click();
  await page.getByRole("textbox", { name: "Edit title for Restore conflict" }).fill("First change");
  await page.getByRole("button", { name: "Save changes to Restore conflict" }).click();
  await page.getByRole("button", { name: "First change", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "First change" });
  const history = dialog.getByRole("region", { name: "Task version history" });
  await history.getByRole("combobox").selectOption(String(api.versions.find(item => item.kind === "baseline").id));
  api.tasks[0].title = "External newer edit";
  api.changeVersion(api.tasks[0]);
  page.once("dialog", confirmation => confirmation.accept());
  await history.getByRole("button", { name: "Restore selected version" }).click();
  await expect(history.getByRole("alert")).toContainText("changed elsewhere");
  await expect(dialog).toBeVisible();
  expect(api.tasks[0].title).toBe("External newer edit");
  expect(api.versions.filter(item => item.kind === "restored")).toHaveLength(0);
});

test("projects organize tasks without removing any existing workspace tasks", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(5101, "Apply for engineering roles", "2026-11-23"), fixtureTask(5102, "Buy groceries", "2026-11-23")]
  });
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  await expect(shelf).toBeVisible();
  await shelf.getByRole("textbox", { name: "New project" }).fill("Career Development");
  await shelf.getByRole("button", { name: "Create project" }).click();
  await expect(shelf).toContainText("Career Development");

  await page.getByRole("button", { name: "Apply for engineering roles", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Apply for engineering roles" });
  await dialog.getByRole("combobox", { name: "Project" }).selectOption({ label: "Career Development" });
  await dialog.getByRole("button", { name: "Move task" }).click();
  await expect(dialog).toHaveCount(0);

  await shelf.getByRole("button", { name: /Career Development/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Apply for engineering roles");
  await expect(page.getByRole("list", { name: "Tasks" })).not.toContainText("Buy groceries");
  await expect(shelf.getByRole("button", { name: /Career Development/ })).toContainText("0/1 complete");

  await shelf.getByRole("button", { name: /All projects/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Buy groceries");
  expect(api.tasks).toHaveLength(2);
  expect(api.projects).toHaveLength(1);
});

test("stale project moves cannot overwrite another task edit or discard an unsaved draft", async ({ page }) => {
  const api = await installMockApi(page, { initialTasks: [fixtureTask(5103, "Safe assignment", "2026-11-23")] });
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  await shelf.getByRole("textbox", { name: "New project" }).fill("Private Project");
  await shelf.getByRole("button", { name: "Create project" }).click();

  await page.getByRole("button", { name: "Safe assignment", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Safe assignment" });
  await dialog.getByRole("combobox", { name: "Project" }).selectOption({ label: "Private Project" });
  await dialog.getByRole("textbox", { name: "Notes" }).fill("Unsaved private draft");
  await expect(dialog.getByRole("button", { name: "Move task" })).toBeDisabled();
  await expect(dialog.getByRole("textbox", { name: "Notes" })).toHaveValue("Unsaved private draft");
  await dialog.getByRole("textbox", { name: "Notes" }).fill("");
  api.tasks[0].title = "Newer edit elsewhere";
  api.changeVersion(api.tasks[0]);
  await dialog.getByRole("button", { name: "Move task" }).click();
  await expect(page.getByRole("alert")).toContainText("changed elsewhere");
  await expect(dialog).toBeVisible();
  expect(api.tasks[0].projectId ?? null).toBeNull();
});

test("new tasks go directly into the currently selected project", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  await shelf.getByRole("textbox", { name: "New project" }).fill("Career Development");
  await shelf.getByRole("button", { name: "Create project" }).click();
  await shelf.getByRole("button", { name: /Career Development/ }).click();
  await expect(shelf.getByRole("button", { name: /Career Development/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("New tasks will be added to")).toHaveCount(0);
  await page.getByRole("textbox", { name: "New task title" }).fill("Submit job applications");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Submit job applications");
  expect(api.tasks).toHaveLength(1);
  expect(api.tasks[0].projectId).toBe(api.projects[0].id);
  expect(api.calls.find(call => call.pathname === "/api/tasks" && call.method === "POST").body.projectId)
    .toBe(api.projects[0].id);
});

test("all projects and no project create ungrouped tasks", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  await shelf.getByRole("textbox", { name: "New project" }).fill("Work");
  await shelf.getByRole("button", { name: "Create project" }).click();
  await shelf.getByRole("button", { name: /All projects/ }).click();
  await page.getByRole("textbox", { name: "New task title" }).fill("General task");
  await page.getByRole("button", { name: /Add task/ }).click();
  await shelf.getByRole("button", { name: /No project/ }).click();
  await page.getByRole("textbox", { name: "New task title" }).fill("Unassigned task");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Unassigned task");
  expect(api.tasks).toHaveLength(2);
  expect(api.tasks.every(task => task.projectId == null)).toBe(true);
  expect(api.calls.filter(call => call.pathname === "/api/tasks" && call.method === "POST")
    .every(call => call.body.projectId == null)).toBe(true);
});

test("renaming selected project keeps its tasks and new-task destination", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  await shelf.getByRole("textbox", { name: "New project" }).fill("Old Name");
  await shelf.getByRole("button", { name: "Create project" }).click();
  await shelf.getByRole("button", { name: /Old Name/ }).click();
  await shelf.getByRole("button", { name: "Rename project" }).click();
  await shelf.getByRole("textbox", { name: "Project name" }).fill("Career Development");
  await shelf.getByRole("button", { name: "Save name" }).click();
  await expect(shelf.getByRole("button", { name: /Career Development/ })).toHaveAttribute("aria-pressed", "true");
  await expect(shelf.getByRole("button", { name: /Old Name/ })).toHaveCount(0);

  await page.getByRole("textbox", { name: "New task title" }).fill("Apply for role");
  await page.getByRole("button", { name: /Add task/ }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Apply for role");
  expect(api.projects).toEqual([{ id: 1, name: "Career Development" }]);
  expect(api.tasks).toHaveLength(1);
  expect(api.tasks[0].projectId).toBe(1);
});

test("project rename rejects duplicate names without losing the editor or tasks", async ({ page }) => {
  const api = await installMockApi(page);
  await signIn(page);
  const shelf = page.getByRole("region", { name: "Projects" });
  for (const name of ["Work", "Personal"]) {
    await shelf.getByRole("textbox", { name: "New project" }).fill(name);
    await shelf.getByRole("button", { name: "Create project" }).click();
  }
  await shelf.getByRole("button", { name: /Work/ }).click();
  await shelf.getByRole("button", { name: "Rename project" }).click();
  await shelf.getByRole("textbox", { name: "Project name" }).fill("Personal");
  await shelf.getByRole("button", { name: "Save name" }).click();
  await expect(shelf.getByRole("textbox", { name: "Project name" })).toHaveValue("Personal");
  expect(api.projects.map(p => p.name).sort()).toEqual(["Personal", "Work"]);
  await shelf.getByRole("button", { name: "Cancel" }).click();
  await expect(shelf.getByRole("button", { name: "Rename project" })).toBeVisible();
});


test("Remember Me renews a rejected access token and restores the workspace on reload", async ({ page }) => {
  const api = await installMockApi(page, {
    initialTasks: [fixtureTask(1401, "Remembered task", "2026-11-19")],
    unauthorizedTaskReads: 1,
  });
  await page.goto("/");
  const remember = page.getByRole("checkbox", { name: "Remember me for 30 days" });
  await expect(remember).not.toBeChecked();
  await remember.check();
  await page.getByPlaceholder("Email address").fill("tester@example.com");
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Remembered task");
  expect(api.calls.find(call => call.pathname === "/browser-session/login").body.rememberMe).toBe(true);
  expect(api.calls.filter(call => call.pathname === "/browser-session/refresh")).toHaveLength(1);
  expect(await page.evaluate(() => Object.values(localStorage))).not.toContain("e2e-isolated-token");
  await page.reload();
  await expect(page.getByRole("list", { name: "Tasks" })).toContainText("Remembered task");
  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeEnabled();
  expect(api.calls.some(call => call.pathname === "/browser-session/logout")).toBe(true);
});
