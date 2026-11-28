import { test, expect } from "@playwright/test";
import { fixtureTask, installMockApi } from "./support/mockApi.js";

test("Vietnamese sign-in and workspace persist without replacing task names or drafts", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const api = await installMockApi(page, { initialTasks: [fixtureTask(10, "Learn AWS", "2026-12-01")], aiPlannerEnabled: true });
  const requests = [];
  await page.route("**/api/ai/copilot", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { reply: "Hãy bắt đầu với công việc đến hạn sớm nhất." } });
  });
  await page.goto("/");
  await page.getByRole("combobox", { name: "Language" }).selectOption("vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await page.getByPlaceholder("Địa chỉ email").fill("tester@example.com");
  await page.getByPlaceholder("Mật khẩu").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Chế độ xem công việc" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Công việc", exact: true })).toContainText("Learn AWS");
  const title = page.getByRole("textbox", { name: "Tên công việc mới" });
  await title.fill("Bản nháp");
  await page.getByRole("combobox", { name: "Ngôn ngữ" }).selectOption("en");
  await expect(page.getByRole("textbox", { name: "New task title" })).toHaveValue("Bản nháp");
  await page.getByRole("combobox", { name: "Language" }).selectOption("vi");

  await page.getByRole("button", { name: /Hỏi Copilot/ }).click();
  const copilot = page.getByRole("region", { name: "Trợ lý năng suất Copilot" });
  await copilot.getByRole("checkbox").check();
  await copilot.getByRole("button", { name: "Tôi nên làm việc gì tiếp theo?" }).click();
  await copilot.getByRole("button", { name: "Gửi câu hỏi" }).click();
  await expect(copilot.getByRole("log")).toContainText("Hãy bắt đầu");
  expect(requests[0].locale).toBe("vi");
  expect(api.calls.filter(call => call.pathname === "/browser-session/login")).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Ngôn ngữ" })).toHaveValue("vi");
});
