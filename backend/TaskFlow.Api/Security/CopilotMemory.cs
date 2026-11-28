using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

internal static class CopilotMemory
{
    private const string Provider = "TaskFlow.CopilotMemory";
    private const string Name = "preferences-v1";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    internal sealed record Preferences(string? ReplyStyle, string? PlanningPreference, int? FocusMinutes)
    {
        internal bool IsValid =>
            ReplyStyle is null or "brief" or "step-by-step" &&
            PlanningPreference is null or "deadlines" or "priority" or "quick-wins" &&
            FocusMinutes is null or 15 or 25 or 45;

        internal bool HasValue => ReplyStyle is not null || PlanningPreference is not null || FocusMinutes is not null;
    }

    internal static void MapCopilotMemory(this WebApplication app)
    {
        var group = app.MapGroup("/api/ai/copilot/memory").RequireAuthorization();
        group.AddEndpointFilter(async (invocation, next) =>
        {
            invocation.HttpContext.Response.Headers.CacheControl = "no-store";
            return await next(invocation);
        });
        group.MapGet("", async (ClaimsPrincipal user, TaskDbContext db, CancellationToken ct) =>
            Results.Ok(new { Memory = await ReadAsync(db, user.FindFirstValue(ClaimTypes.NameIdentifier)!, ct) }));
        group.MapPut("", SaveAsync);
        group.MapDelete("", DeleteAsync);
    }

    private static IQueryable<IdentityUserToken<string>> OwnedMemory(TaskDbContext db, string userId) =>
        db.Set<IdentityUserToken<string>>().Where(row => row.UserId == userId &&
            row.LoginProvider == Provider && row.Name == Name);

    internal static async Task<Preferences?> ReadAsync(TaskDbContext db, string userId, CancellationToken ct)
    {
        var value = await OwnedMemory(db, userId).Select(row => row.Value).SingleOrDefaultAsync(ct);
        if (value is null) return null;
        try
        {
            var preferences = JsonSerializer.Deserialize<Preferences>(value, Json);
            return preferences is { IsValid: true, HasValue: true } ? preferences : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static async Task<IResult> SaveAsync(Preferences input, ClaimsPrincipal user,
        TaskDbContext db, CancellationToken ct)
    {
        if (!input.IsValid || !input.HasValue)
            return Results.BadRequest("Choose at least one supported preference.");

        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var value = JsonSerializer.Serialize(input, Json);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "AspNetUserTokens" ("UserId", "LoginProvider", "Name", "Value")
            VALUES ({userId}, {Provider}, {Name}, {value})
            ON CONFLICT ("UserId", "LoginProvider", "Name") DO UPDATE
            SET "Value" = excluded."Value"
            """, ct);
        return Results.Ok(new { Memory = input });
    }

    private static async Task<IResult> DeleteAsync(ClaimsPrincipal user, TaskDbContext db, CancellationToken ct)
    {
        await OwnedMemory(db, user.FindFirstValue(ClaimTypes.NameIdentifier)!).ExecuteDeleteAsync(ct);
        return Results.NoContent();
    }
}
