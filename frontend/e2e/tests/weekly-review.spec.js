import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi, signIn } from "./support/mockApi.js";

test("weekly recap is available before consent and survives an AI failure", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installMockApi(page, { initialTasks: [fixtureTask(1, "Local task", "2026-11-28")] });
  const summary = { startDate: "2026-11-22", endDate: "2026-11-28", completions: 8,
    previousCompletions: 5, reopenings: 1, activeDays: 4, blocked: 2, overdue: 1,
    dueNextSevenDays: 3, recentCompletions: [{ title: "Finish API tests" }], focus: "Review one unfinished prerequisite on a blocked task." };
  let recap = 0;
  const requests = [];
  await page.route("**/api/analytics/weekly-review", route => {
    recap++;
    return route.fulfill({ json: { summary, aiAvailable: true } });
  });
  await page.route("**/api/analytics/weekly-review/focus", route => {
    requests.push(route.request().postDataJSON());
    return requests.length === 1 ? route.fulfill({ status: 503, json: {} }) :
      route.fulfill({ json: { summary, focus: "Unblock one task first." } });
  });

  await signIn(page);
  await page.getByRole("button", { name: /Insights & rewards/ }).click();
  expect(recap).toBe(0);
  await page.getByText("Weekly review", { exact: true }).click();
  const review = page.locator(".weekly-review");
  await expect(review.getByText("2026-11-22 to 2026-11-28 · UTC")).toBeVisible();
  await expect(review).toContainText("Review one unfinished prerequisite");
  await expect(review.getByText("Finish API tests")).toBeVisible();
  const generate = review.getByRole("button", { name: "Generate AI focus" });
  await expect(generate).toBeDisabled();
  expect(requests).toHaveLength(0);
  await review.getByRole("checkbox").check();
  await generate.click();
  await expect(review.getByRole("alert")).toContainText("Your recap is still available");
  await expect(review).toContainText("Review one unfinished prerequisite");
  await generate.click();
  await expect(review.getByText(/Unblock one task first/)).toBeVisible();
  expect(requests).toEqual([{ consent: true }, { consent: true }]);
  await review.getByRole("checkbox").uncheck();
  await expect(review.getByText(/Unblock one task first/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
