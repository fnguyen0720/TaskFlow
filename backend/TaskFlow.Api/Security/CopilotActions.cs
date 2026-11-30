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

    private const string UndoPurpose = "TaskFlow.CopilotAction.Undo.v1";
    private static readonly TimeSpan UndoLifetime = TimeSpan.FromMinutes(30);
    private sealed record UndoTicket(string BatchId, string UserId, UndoTask[] Tasks);
    private sealed record UndoTask(int Id, string Title, string Version, long VersionId,
        string? PreviousPriority, string? Priority, bool DateChanged, DateTime? PreviousDueDate, DateTime? DueDate);
    public sealed record UndoApproval(string? Token);

    private const string BatchPurpose = "TaskFlow.CopilotAction.Batch.v1";

    private sealed record BatchTicket(string Id, string UserId, Ticket[] Changes);
    public sealed record BatchSelection(int Index, string? Priority, DateOnly? DueDate);
    public sealed record BatchApproval(bool Confirm, string? Token, BatchSelection[]? Changes);
    internal sealed record BatchProposal(string Token, Proposal[] Changes);

    private sealed record Ticket(string Id, string UserId, string Kind, int? TaskId, string? Version);
    internal sealed record Proposal(string Token, string Kind, string? TaskTitle, string? Title,
        string? Priority, DateOnly? DueDate, string? CurrentPriority, DateOnly? CurrentDueDate);
    public sealed record Approval(bool Confirm, string? Token, string? Title, string? Priority, DateOnly? DueDate);

    public static Proposal? Propose(AiCopilot.ActionDraft? action, IReadOnlyList<AiDailyFocus.Candidate> candidates,
        IReadOnlyList<TaskItem> tasks, string userId, IDataProtectionProvider protection)
    {
        return BuildProposal(action, candidates, tasks, userId, protection, out _);
    }

    private static Proposal? BuildProposal(AiCopilot.ActionDraft? action, IReadOnlyList<AiDailyFocus.Candidate> candidates,
        IReadOnlyList<TaskItem> tasks, string userId, IDataProtectionProvider? protection, out Ticket? ticket)
    {
        ticket = null;
        if (action is null || action.Kind is not ("create" or "priority" or "reschedule")) return null;
        TaskItem? target = null;
        if (action.Kind != "create")
        {
            if (action.TaskRef is not int reference || reference < 1 || reference > candidates.Count) return null;
            target = tasks.First(t => t.Id == candidates[reference - 1].Id);
        }
        else if (action.TaskRef is not null) return null;

        if (Validate(action.Kind, action.Title, action.Priority, action.DueDate) is not null) return null;

        ticket = new Ticket(Guid.NewGuid().ToString("N"), userId, action.Kind, target?.Id, target?.Version);
        var token = protection?.CreateProtector(Purpose).ToTimeLimitedDataProtector()
            .Protect(JsonSerializer.Serialize(ticket), TimeSpan.FromMinutes(30));
        return new(token ?? "", action.Kind, target?.Title, action.Title?.Trim(), action.Priority, action.DueDate,
            target?.Priority, target?.DueDate is DateTime due ? DateOnly.FromDateTime(due) : null);
    }

    internal static BatchProposal? ProposeBatch(AiCopilot.ActionDraft[]? actions,
        IReadOnlyList<AiDailyFocus.Candidate> candidates, IReadOnlyList<TaskItem> tasks,
        string userId, IDataProtectionProvider protection)
    {
        if (actions is not { Length: >= 2 and <= 3 }) return null;
        var changes = new List<Ticket>();
        var previews = new List<Proposal>();
        foreach (var action in actions)
        {
            if (action?.Kind is not ("priority" or "reschedule")) return null;
            var preview = BuildProposal(action, candidates, tasks, userId, null, out var change);
            if (preview is null || change is null ||
                changes.Any(other => other.TaskId == change.TaskId && other.Kind == change.Kind)) return null;
            changes.Add(change);
            previews.Add(preview);
        }
        var ticket = new BatchTicket(Guid.NewGuid().ToString("N"), userId, changes.ToArray());
        var token = protection.CreateProtector(BatchPurpose).ToTimeLimitedDataProtector()
            .Protect(JsonSerializer.Serialize(ticket), TimeSpan.FromMinutes(30));
        return new(token, previews.ToArray());
    }

    public static async Task<IResult> ApplyBatchAsync(BatchApproval approval, ClaimsPrincipal user,
        TaskDbContext db, IDataProtectionProvider protection, HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!approval.Confirm || approval.Token is not { Length: > 0 and <= 4096 } ||
            approval.Changes is not { Length: >= 1 and <= 3 } selections ||
            selections.Any(item => item is null) ||
            selections.Select(item => item.Index).Distinct().Count() != selections.Length)
            return Results.BadRequest("Select and explicitly confirm valid changes.");

        BatchTicket? batch;
        try
        {
            var json = protection.CreateProtector(BatchPurpose).ToTimeLimitedDataProtector().Unprotect(approval.Token);
            batch = JsonSerializer.Deserialize<BatchTicket>(json);
        }
        catch (CryptographicException)
        {
            return Results.BadRequest("This proposal expired or is invalid. Ask Copilot for a new one.");
        }

        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
        if (batch is null || batch.UserId != userId) return Results.NotFound();
        if (selections.Any(item => item.Index < 0 || item.Index >= batch.Changes.Length ||
            Validate(batch.Changes[item.Index].Kind, null, item.Priority, item.DueDate) is not null))
            return Results.BadRequest("A selected change has invalid fields.");

        var ct = context.RequestAborted;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var undoProtector = protection.CreateProtector(UndoPurpose).ToTimeLimitedDataProtector();
        if (!await ClaimAsync(db, userId, batch.Id, ct))
        {
            var value = await db.Set<IdentityUserToken<string>>().Where(row => row.UserId == userId &&
                row.LoginProvider == ReceiptProvider && row.Name == batch.Id).Select(row => row.Value).SingleAsync(ct);
            var savedToken = value is { Length: > 20 } ? value[20..] : null;
            var saved = ReadUndo(undoProtector, savedToken);
            var undone = await db.Set<IdentityUserToken<string>>().AnyAsync(row => row.UserId == userId &&
                row.LoginProvider == ReceiptProvider && row.Name == "undo-" + batch.Id, ct);
            return BatchResult(true, undone ? null : saved, undone ? null : savedToken);
        }

        var undoTasks = new List<UndoTask>();

        // Stable task order limits lock contention between overlapping approvals.
        var groups = selections.GroupBy(item => batch.Changes[item.Index].TaskId).OrderBy(group => group.Key);
        foreach (var group in groups)
        {
            var original = await db.Tasks.AsNoTracking()
                .SingleOrDefaultAsync(task => task.Id == group.Key && task.UserId == userId, ct);
            if (original is null) return Results.NotFound();
            if (group.Any(item => batch.Changes[item.Index].Version != original.Version)) return Stale();

            var priority = group.SingleOrDefault(item => batch.Changes[item.Index].Kind == "priority")?.Priority;
            var date = group.SingleOrDefault(item => batch.Changes[item.Index].Kind == "reschedule")?.DueDate;
            if (priority == original.Priority) priority = null;
            var dueDate = date?.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            var dateChanged = date.HasValue && dueDate != original.DueDate;
            if (priority is null && !dateChanged) continue;

            var updated = await UpdateAsync(db, original, priority, dateChanged, dueDate, ct);
            if (updated is null) return Stale();
            undoTasks.Add(new(original.Id, original.Title, updated.Version, 0,
                priority is null ? null : original.Priority, priority, dateChanged, original.DueDate, updated.DueDate));
        }
        await db.SaveChangesAsync(ct);

        UndoTicket? undo = null;
        string? undoToken = null;
        if (undoTasks.Count > 0)
        {
            var taskIds = undoTasks.Select(task => task.Id).ToArray();
            var versions = await db.TaskVersions.Where(row => row.UserId == userId && taskIds.Contains(row.TaskId))
                .GroupBy(row => row.TaskId).Select(group => new { TaskId = group.Key, Id = group.Max(row => row.Id) })
                .ToDictionaryAsync(row => row.TaskId, row => row.Id, ct);
            undo = new(batch.Id, userId, undoTasks.Select(task => task with { VersionId = versions[task.Id] }).ToArray());
            undoToken = undoProtector.Protect(JsonSerializer.Serialize(undo), UndoLifetime);
            var receipt = Stamp(DateTimeOffset.UtcNow.AddDays(1)) + ":" + undoToken;
            await db.Set<IdentityUserToken<string>>().Where(row => row.UserId == userId &&
                row.LoginProvider == ReceiptProvider && row.Name == batch.Id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(row => row.Value, receipt), ct);
        }
        await transaction.CommitAsync(ct);
        return BatchResult(false, undo, undoToken);
    }

    public static async Task<IResult> UndoBatchAsync(UndoApproval input, ClaimsPrincipal user,
        TaskDbContext db, IDataProtectionProvider protection, HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        var undo = ReadUndo(protection.CreateProtector(UndoPurpose).ToTimeLimitedDataProtector(), input.Token);
        if (undo is null) return Results.BadRequest();
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
        if (undo.UserId != userId) return Results.NotFound();

        var ct = context.RequestAborted;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (!await ClaimAsync(db, userId, "undo-" + undo.BatchId, ct)) return Results.Ok();

        foreach (var change in undo.Tasks)
        {
            var task = await db.Tasks.AsNoTracking()
                .SingleOrDefaultAsync(row => row.Id == change.Id && row.UserId == userId, ct);
            if (task is null || task.Version != change.Version ||
                await UpdateAsync(db, task, change.PreviousPriority, change.DateChanged,
                    change.PreviousDueDate, ct, change.VersionId) is null)
                return Results.Conflict(new { TaskTitle = change.Title });
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok();
    }

    private static UndoTicket? ReadUndo(ITimeLimitedDataProtector protector, string? token)
    {
        if (token is not { Length: > 0 and <= 8192 }) return null;
        try { return JsonSerializer.Deserialize<UndoTicket>(protector.Unprotect(token)); }
        catch (CryptographicException) { return null; }
    }

    private static IResult BatchResult(bool alreadyApplied, UndoTicket? undo, string? undoToken)
    {
        return Results.Ok(new
        {
            AlreadyApplied = alreadyApplied,
            UndoToken = undo is null ? null : undoToken,
            Changes = undo?.Tasks.Select(task => new {
                TaskTitle = task.Title, task.PreviousPriority, task.Priority,
                task.DateChanged, task.PreviousDueDate, task.DueDate
            })
        });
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
        if (!await ClaimAsync(db, userId, ticket.Id, ct)) return Results.Ok(new { AlreadyApplied = true });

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

            if (await UpdateAsync(db, original, approval.Priority, approval.DueDate.HasValue, desiredDate, ct) is null) return Stale();
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new { AlreadyApplied = false });
    }

    private static async Task<bool> ClaimAsync(TaskDbContext db, string userId, string receiptId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        // Claim the proposal atomically with the task write. Both supported providers
        // enforce the existing Identity token primary key during concurrent inserts.
        var claimed = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "AspNetUserTokens" ("UserId", "LoginProvider", "Name", "Value")
            VALUES ({userId}, {ReceiptProvider}, {receiptId}, {Stamp(now.AddDays(1))})
            ON CONFLICT ("UserId", "LoginProvider", "Name") DO NOTHING
            """, ct);
        if (claimed == 0) return false;
        var cutoff = Stamp(now);
        await db.Set<IdentityUserToken<string>>()
            .Where(row => row.UserId == userId && row.LoginProvider == ReceiptProvider &&
                string.Compare(row.Value, cutoff) < 0).ExecuteDeleteAsync(ct);

        return true;
    }

    private static async Task<TaskItem?> UpdateAsync(TaskDbContext db, TaskItem original, string? priority,
        bool dateChanged, DateTime? dueDate, CancellationToken ct, long? versionId = null)
    {
        var unchanged = TaskEditVersion.Unchanged(db.Tasks, original);
        if (versionId.HasValue)
            unchanged = unchanged.Where(task => !db.TaskVersions.Any(row =>
                row.TaskId == task.Id && row.UserId == task.UserId && row.Id > versionId.Value));
        var changed = await unchanged.ExecuteUpdateAsync(setters => setters
            .SetProperty(task => task.Priority, priority ?? original.Priority)
            .SetProperty(task => task.DueDate, dateChanged ? dueDate : original.DueDate), ct);
        if (changed == 0) return null;

        if (priority is not null) TaskActivityKinds.Record(db, original.UserId!, original.Id, TaskActivityKinds.Edited);
        if (dateChanged) TaskActivityKinds.Record(db, original.UserId!, original.Id, TaskActivityKinds.Rescheduled);
        return await TaskVersionHistory.RecordChangeAsync(db, original,
            versionId.HasValue ? "restored" : priority is not null ? "edited" : "rescheduled");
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
