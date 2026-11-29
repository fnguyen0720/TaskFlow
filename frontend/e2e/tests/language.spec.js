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

test("Vietnamese covers dashboard progress, notifications, and workload suggestions", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-28T12:00:00Z"));
  await installMockApi(page, {
    initialTasks: [
      { ...fixtureTask(10, "Learn AWS", "2026-11-27"), priority: "High" },
      fixtureTask(11, "Review notes", "2026-11-28"),
    ],
    aiPlannerEnabled: true,
  });
  await page.addInitScript(() => localStorage.setItem("taskflow_language", "vi"));
  await page.goto("/");
  await page.getByPlaceholder("Địa chỉ email").fill("tester@example.com");
  await page.getByPlaceholder("Mật khẩu").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const momentum = page.getByRole("region", { name: "Đà tiến bộ" });
  await expect(momentum.getByText("Hoạt động trong tuần")).toBeVisible();
  await expect(momentum.getByRole("img")).toHaveAccessibleName(/lượt hoàn thành/);
  const upNext = page.getByRole("region", { name: "Ưu tiên hôm nay" });
  await expect(upNext.getByText("Learn AWS")).toBeVisible();
  await expect(upNext.getByText("Cao", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Thông báo, / }).click();
  const notifications = page.getByRole("region", { name: "Trung tâm thông báo" });
  await notifications.getByRole("button", { name: "Tùy chọn" }).click();
  await expect(notifications.getByText("Công việc quá hạn", { exact: true })).toBeVisible();
  await notifications.getByRole("button", { name: "Đóng trung tâm thông báo" }).click();
  const suggestion = page.getByRole("group", { name: "Gợi ý về khối lượng công việc" });
  await expect(suggestion).toContainText("1 công việc quá hạn");
  await suggestion.getByRole("button", { name: "Soạn kế hoạch với Copilot" }).click();
  await expect(page.getByRole("textbox", { name: "Đặt câu hỏi" })).toHaveValue(/Giúp tôi sắp xếp/);
});

test("Vietnamese localizes expanded insights, achievements, and project controls", async ({ page }) => {
  await installMockApi(page, { initialProjects: [{ id: 5, name: "All projects" }] });
  await page.goto("/");
  await page.getByPlaceholder("Email address").fill("tester@example.com");
  await page.getByPlaceholder("Password").fill("ValidPassword123!");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("vi");
  const projects = page.getByRole("region", { name: "Dự án", exact: true });
  await expect(projects.getByRole("button", { name: /Tất cả dự án/ })).toBeVisible();
  await expect(projects.getByRole("button", { name: /All projects/ })).toBeVisible();
  await expect(projects.getByRole("button", { name: "Tạo dự án" })).toBeVisible();
  await page.getByRole("button", { name: /Thông tin và thành tích/ }).click();
  const progression = page.getByRole("region", { name: "Tiến độ và thành tích" });
  await progression.getByRole("button", { name: "Hiện thành tích" }).click();
  await expect(progression.getByRole("heading", { name: "Thử thách 7 ngày" })).toBeVisible();
  const insights = page.getByRole("region", { name: "Thống kê năng suất" });
  await insights.getByRole("button", { name: "Hiện thống kê" }).click();
  await expect(insights.getByRole("heading", { name: "Lịch sử hoàn thành · 30 ngày qua" })).toBeVisible();
  await expect(insights.getByRole("heading", { name: "Gợi ý tháo gỡ vướng mắc" })).toBeVisible();
  await expect(insights.getByRole("heading", { name: "Gợi ý lập kế hoạch" })).toBeVisible();
});
