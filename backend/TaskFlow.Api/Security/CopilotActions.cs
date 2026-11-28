using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

internal static class CopilotActions
{
    private const string ReceiptProvider = "TaskFlow.CopilotAction";
    private const string Purpose = "TaskFlow.CopilotAction.v1";

    private sealed record Ticket(string Id, string UserId, string Kind, int? TaskId, string? Version);
    internal sealed record Proposal(string Token, string Kind, string? TaskTitle, string? Title,
        string? Priority, DateOnly? DueDate, string? CurrentPriority, DateOnly? CurrentDueDate);
    public sealed record Approval(bool Confirm, string? Token, string? Title, string? Priority, DateOnly? DueDate);

    public static Proposal? Propose(AiCopilot.ActionDraft? action, IReadOnlyList<AiDailyFocus.Candidate> candidates,
        IReadOnlyList<TaskItem> tasks, string userId, IDataProtectionProvider protection)
    {
        if (action is null || action.Kind is not ("create" or "priority" or "reschedule")) return null;
        TaskItem? target = null;
        if (action.Kind != "create")
        {
            if (action.TaskRef is not int reference || reference < 1 || reference > candidates.Count) return null;
            target = tasks.First(t => t.Id == candidates[reference - 1].Id);
        }
        else if (action.TaskRef is not null) return null;

        if (Validate(action.Kind, action.Title, action.Priority, action.DueDate) is not null) return null;

        var ticket = new Ticket(Guid.NewGuid().ToString("N"), userId, action.Kind, target?.Id, target?.Version);
        var token = protection.CreateProtector(Purpose).ToTimeLimitedDataProtector()
            .Protect(JsonSerializer.Serialize(ticket), TimeSpan.FromMinutes(30));
        return new(token, action.Kind, target?.Title, action.Title?.Trim(), action.Priority, action.DueDate,
            target?.Priority, target?.DueDate is DateTime due ? DateOnly.FromDateTime(due) : null);
    }

    public static async Task<IResult> ApplyAsync(Approval approval, ClaimsPrincipal user, TaskDbContext db,
        IDataProtectionProvider protection, HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!approval.Confirm || approval.Token is not { Length: > 0 and <= 2048 })
            return Results.BadRequest("Review and explicitly confirm the proposed action first.");
        Ticket? ticket;
        try
        {
            var json = protection.CreateProtector(Purpose).ToTimeLimitedDataProtector().Unprotect(approval.Token);
            ticket = JsonSerializer.Deserialize<Ticket>(json);
        }
        catch (CryptographicException)
        {
            return Results.BadRequest("This proposal expired or is invalid. Ask Copilot for a new one.");
        }

        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
        if (ticket is null || ticket.UserId != userId) return Results.NotFound();
        var validation = Validate(ticket.Kind, approval.Title, approval.Priority, approval.DueDate);
        if (validation is not null) return Results.BadRequest(validation);

        var ct = context.RequestAborted;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var now = DateTimeOffset.UtcNow;
        // Claim the proposal atomically with the task write. Both supported providers
        // enforce the existing Identity token primary key during concurrent inserts.
        var claimed = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "AspNetUserTokens" ("UserId", "LoginProvider", "Name", "Value")
            VALUES ({userId}, {ReceiptProvider}, {ticket.Id}, {Stamp(now.AddDays(1))})
            ON CONFLICT ("UserId", "LoginProvider", "Name") DO NOTHING
            """, ct);
        if (claimed == 0) return Results.Ok(new { AlreadyApplied = true });
        var cutoff = Stamp(now);
        await db.Set<IdentityUserToken<string>>()
            .Where(row => row.UserId == userId && row.LoginProvider == ReceiptProvider &&
                string.Compare(row.Value, cutoff) < 0).ExecuteDeleteAsync(ct);

        var desiredDate = approval.DueDate?.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        if (ticket.Kind == "create")
        {
            var task = new TaskItem { UserId = userId, Title = approval.Title!.Trim(),
                Priority = approval.Priority!, DueDate = desiredDate };
            db.Tasks.Add(task);
            await db.SaveChangesAsync(ct);
            TaskActivityKinds.Record(db, userId, task.Id, TaskActivityKinds.Created);
            TaskVersionHistory.Add(db, task, "created");
        }
        else
        {
            var original = await db.Tasks.AsNoTracking().SingleOrDefaultAsync(
                task => task.Id == ticket.TaskId && task.UserId == userId, ct);
            if (original is null) return Results.NotFound();
            if (original.Version != ticket.Version) return Stale();

            var unchanged = TaskEditVersion.Unchanged(db.Tasks, original);
            var kind = ticket.Kind == "priority" ? "edited" : "rescheduled";
            var changed = ticket.Kind == "priority"
                ? await unchanged.ExecuteUpdateAsync(setters => setters.SetProperty(t => t.Priority, approval.Priority!), ct)
                : await unchanged.ExecuteUpdateAsync(setters => setters.SetProperty(t => t.DueDate, desiredDate), ct);
            if (changed == 0) return Stale();

            TaskActivityKinds.Record(db, userId, original.Id, ticket.Kind == "priority"
                ? TaskActivityKinds.Edited : TaskActivityKinds.Rescheduled);
            await TaskVersionHistory.RecordChangeAsync(db, original, kind);
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new { AlreadyApplied = false });
    }

    private static string Stamp(DateTimeOffset time) => time.UtcTicks.ToString("D19", CultureInfo.InvariantCulture);

    private static IResult Stale() => Results.Conflict("This task changed. Ask Copilot for an updated proposal.");

    private static string? Validate(string kind, string? title, string? priority, DateOnly? dueDate)
    {
        return kind switch
        {
            "create" when title is not null && priority is not null =>
                TaskInputValidator.Validate(new TaskItem { Title = title, Priority = priority }),
            "priority" when title is null && priority is not null && dueDate is null =>
                TaskInputValidator.Validate(new TaskItem { Title = "Existing task", Priority = priority }),
            "reschedule" when title is null && priority is null && dueDate is not null => null,
            _ => "The proposed action has invalid or missing fields."
        };
    }
}
