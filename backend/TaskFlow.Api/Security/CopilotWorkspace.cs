using Microsoft.EntityFrameworkCore;

public sealed record CopilotWorkspace(int Open, int Overdue, int DueToday, int DueNextSevenDays,
    int HighPriority, int Blocked, int Unscheduled)
{
    public static async Task<CopilotWorkspace> ReadAsync(IQueryable<TaskItem> openTasks,
        IQueryable<TaskDependency> dependencies, DateTime todayUtc, CancellationToken ct)
    {
        var tomorrow = todayUtc.AddDays(1);
        var end = tomorrow.AddDays(7);
        var rows = from task in openTasks
                   select new
                   {
                       task.DueDate,
                       task.Priority,
                       Blocked = dependencies.Any(edge => edge.TaskId == task.Id &&
                           openTasks.Any(prerequisite => prerequisite.Id == edge.DependsOnTaskId))
                   };

        return await rows.GroupBy(_ => 1).Select(group => new CopilotWorkspace(
            group.Count(),
            group.Count(task => task.DueDate < todayUtc),
            group.Count(task => task.DueDate >= todayUtc && task.DueDate < tomorrow),
            group.Count(task => task.DueDate >= tomorrow && task.DueDate < end),
            group.Count(task => task.Priority == "High"),
            group.Count(task => task.Blocked),
            group.Count(task => task.DueDate == null)))
            .SingleOrDefaultAsync(ct) ?? new(0, 0, 0, 0, 0, 0, 0);
    }
}
