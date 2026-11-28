using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.EntityFrameworkCore;

internal sealed class PostgresDataProtectionKeys(IServiceScopeFactory scopes) : IXmlRepository
{
    // Coordinate initial table creation across overlapping releases.
    public static async Task EnsureCreatedAsync(IServiceProvider services)
    {
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TaskDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1827364910)");
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS public."TaskFlowDataProtectionKeys" (
                "Id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                "Xml" text NOT NULL
            )
            """);
        await transaction.CommitAsync();
    }

    public IReadOnlyCollection<XElement> GetAllElements()
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TaskDbContext>();
        return db.Database.SqlQueryRaw<string>("""
            SELECT "Xml" FROM public."TaskFlowDataProtectionKeys" ORDER BY "Id"
            """).AsEnumerable().Select(xml => XElement.Parse(xml)).ToArray();
    }

    public void StoreElement(XElement element, string friendlyName)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TaskDbContext>();
        var xml = element.ToString(SaveOptions.DisableFormatting);
        db.Database.ExecuteSqlInterpolated($"""
            INSERT INTO public."TaskFlowDataProtectionKeys" ("Xml") VALUES ({xml})
            """);
    }
}
