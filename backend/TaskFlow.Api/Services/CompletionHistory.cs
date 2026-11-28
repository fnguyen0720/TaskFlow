using System.Globalization;
using Microsoft.EntityFrameworkCore;

internal static class CompletionHistory
{
    internal sealed record Day(string Date, int Completed, int Reopened);

    internal static async Task<Day[]> ReadAsync(TaskDbContext db, string userId,
        DateTime todayUtc, int windowDays, CancellationToken ct)
    {
        var start = todayUtc.AddDays(1 - windowDays);
        var end = todayUtc.AddDays(1);
        var events = await db.TaskActivities.AsNoTracking()
            .Where(row => row.UserId == userId &&
                (row.Kind == TaskActivityKinds.Completed || row.Kind == TaskActivityKinds.Reopened) &&
                row.OccurredAt >= start && row.OccurredAt < end)
            .Select(row => new { row.Kind, row.OccurredAt })
            .ToListAsync(ct);
        var grouped = events.GroupBy(row => row.OccurredAt.Date).ToDictionary(group => group.Key,
            group => (Completed: group.Count(row => row.Kind == TaskActivityKinds.Completed),
                Reopened: group.Count(row => row.Kind == TaskActivityKinds.Reopened)));
        return Enumerable.Range(0, windowDays).Select(offset =>
        {
            var date = start.AddDays(offset);
            var counts = grouped.GetValueOrDefault(date);
            return new Day(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), counts.Completed, counts.Reopened);
        }).ToArray();
    }
}
