using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

internal static class WeeklyReview
{
    internal sealed record Request(bool Consent);

    private sealed record Accomplishment(string Title);

    private sealed record Summary(string StartDate, string EndDate, int Completions, int PreviousCompletions,
        int Reopenings, int ActiveDays, int Blocked, int Overdue, int DueNextSevenDays, string Focus, Accomplishment[] RecentCompletions);

    internal static void MapWeeklyReview(this WebApplication app)
    {
        var group = app.MapGroup("/api/analytics/weekly-review").RequireAuthorization();
        group.MapGet("", async (ClaimsPrincipal user, TaskDbContext db, IConfiguration config, HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            var summary = await ReadAsync(db, user.FindFirstValue(ClaimTypes.NameIdentifier)!, context.RequestAborted);
            return Results.Ok(new { Summary = summary, AiAvailable = AiCoachExplanation.IsEnabled(config) });
        });

        group.MapPost("/focus", async (Request input, ClaimsPrincipal user, TaskDbContext db,
            IConfiguration config, IHttpClientFactory clients, HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (!input.Consent) return Results.BadRequest("Consent is required for AI interpretation.");
            if (!AiCoachExplanation.IsEnabled(config))
                return Results.Problem("AI interpretation is unavailable.", statusCode: 503);

            var ct = context.RequestAborted;
            var summary = await ReadAsync(db, user.FindFirstValue(ClaimTypes.NameIdentifier)!, ct);
            var evidence = $"Completion events in the last seven UTC calendar days including today: {summary.Completions}; " +
                $"previous seven: {summary.PreviousCompletions}. Days with a recorded completion: {summary.ActiveDays}. " +
                $"Reopen events: {summary.Reopenings}. Currently blocked tasks: {summary.Blocked}. " +
                $"Currently overdue tasks: {summary.Overdue}. Open tasks due from tomorrow through seven days from today: {summary.DueNextSevenDays}.";
            try
            {
                var focus = await AiCoachExplanation.GenerateAsync(evidence, config, clients, ct,
                    "Suggest one practical focus for the coming week in one or two short plain-text sentences. " +
                    "Use only the supplied counts. Treat completions as events and today as a partial day. " +
                    "Current backlog counts do not show how long a task has been blocked or why work changed. " +
                    "Do not invent task names, deadlines or causes. No links or markdown.");
                return focus is null ? Results.Problem("AI interpretation is unavailable.", statusCode: 502)
                    : Results.Ok(new { Focus = focus, Summary = summary });
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception)
            {
                return Results.Problem("AI interpretation is unavailable.", statusCode: 502);
            }
        }).RequireRateLimiting("ai-coach");
    }

    private static async Task<Summary> ReadAsync(TaskDbContext db, string userId, CancellationToken ct)
    {
        var today = DateTime.UtcNow.Date;
        var days = await CompletionHistory.ReadAsync(db, userId, today, 14, ct);
        var week = days[7..];
        var start = today.AddDays(-6);
        var end = today.AddDays(1);
        var latestCompletions = db.TaskActivities.AsNoTracking()
            .Where(row => row.UserId == userId && row.Kind == TaskActivityKinds.Completed &&
                row.OccurredAt >= start && row.OccurredAt < end)
            .GroupBy(row => row.TaskId)
            .Select(group => new { TaskId = group.Key, Latest = group.Max(row => row.OccurredAt) });
        var recent = await (
            from completion in latestCompletions
            join task in db.Tasks.AsNoTracking().Where(task => task.UserId == userId)
                on completion.TaskId equals task.Id
            orderby completion.Latest descending, task.Id
            select new Accomplishment(task.Title)
        ).Take(5).ToArrayAsync(ct);
        var open = db.Tasks.AsNoTracking().Where(task => task.UserId == userId && !task.Completed);
        var workspace = await CopilotWorkspace.ReadAsync(open, db.TaskDependencies.AsNoTracking(), today, ct);
        var focus = workspace.Blocked > 0 ? "Review one unfinished prerequisite on a blocked task."
            : workspace.Overdue > 0 ? "Pick one overdue task to finish or reschedule."
            : workspace.DueNextSevenDays > 0 ? "Pick one upcoming task and start it early."
            : "Choose one task to focus on next week.";
        return new Summary(week[0].Date, week[^1].Date, week.Sum(day => day.Completed),
            days[..7].Sum(day => day.Completed), week.Sum(day => day.Reopened),
            week.Count(day => day.Completed > 0), workspace.Blocked, workspace.Overdue, workspace.DueNextSevenDays, focus, recent);
    }
}
