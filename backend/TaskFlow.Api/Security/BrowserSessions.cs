using Microsoft.AspNetCore.Cors;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

internal static class BrowserSessions
{
    private const string Provider = "TaskFlow.BrowserSession";
    private const string Claim = "taskflow_browser_session";
    private const string Cookie = "taskflow_session";
    private const string Path = "/browser-session";
    private static readonly TimeSpan AccessLifetime = TimeSpan.FromMinutes(10);

    public static void MapBrowserSessions(this WebApplication app)
    {
        var routes = app.MapGroup(Path).WithMetadata(new DisableCorsAttribute()).RequireRateLimiting("authentication");
        routes.AddEndpointFilter(async (invocation, next) =>
        {
            var context = invocation.HttpContext;
            context.Response.Headers.CacheControl = "no-store";
            if (context.Request.Headers["X-TaskFlow-Session"] != "1" ||
                context.Request.Headers["Sec-Fetch-Site"] == "cross-site")
                return Results.BadRequest();

            return await next(invocation);
        });
        routes.MapPost("/login", LoginAsync);
        routes.MapPost("/refresh", RefreshAsync);
        routes.MapPost("/logout", LogoutAsync);
    }

    public static async Task ValidateAsync(HttpContext context, RequestDelegate next)
    {
        var session = context.User.FindFirstValue(Claim);
        if (session is not null)
        {
            var db = context.RequestServices.GetRequiredService<TaskDbContext>();
            var account = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
            var record = await (
                from token in db.Set<IdentityUserToken<string>>()
                join user in db.Users on token.UserId equals user.Id
                where token.UserId == account && token.LoginProvider == Provider && token.Name == session
                select new { token.Value, user.SecurityStamp }
            ).SingleOrDefaultAsync(context.RequestAborted);
            if (record is null || !IsCurrent(record.Value, record.SecurityStamp))
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }
        }
        await next(context);
    }

    private static async Task<IResult> LoginAsync(LoginRequest request, HttpContext context,
        UserManager<ApplicationUser> users, SignInManager<ApplicationUser> signIn, TaskDbContext db,
        IOptionsMonitor<BearerTokenOptions> options, IWebHostEnvironment environment)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrEmpty(request.Password))
            return Results.BadRequest();
        var user = await users.FindByEmailAsync(request.Email);
        if (user is null) return Results.Unauthorized();

        var result = await signIn.CheckPasswordSignInAsync(user, request.Password, lockoutOnFailure: true);
        if (!result.Succeeded || await users.GetTwoFactorEnabledAsync(user)) return Results.Unauthorized();

        await RemoveAsync(context, db);
        var now = FormatExpiry(DateTimeOffset.UtcNow);
        await db.Set<IdentityUserToken<string>>()
            .Where(item => item.UserId == user.Id && item.LoginProvider == Provider &&
                string.Compare(item.Value!.Substring(0, 19), now) <= 0)
            .ExecuteDeleteAsync(context.RequestAborted);

        var secret = RandomNumberGenerator.GetBytes(32);
        var session = Hash(secret);
        var expires = DateTimeOffset.UtcNow.AddDays(request.RememberMe ? 30 : 1);
        db.Set<IdentityUserToken<string>>().Add(new()
        {
            UserId = user.Id,
            LoginProvider = Provider,
            Name = session,
            Value = FormatExpiry(expires) + ":" + await users.GetSecurityStampAsync(user)
        });
        var response = await IssueAsync(user, session, signIn, options);
        await db.SaveChangesAsync(context.RequestAborted);
        var cookie = CookieOptions(environment);
        if (request.RememberMe) cookie.Expires = expires;
        context.Response.Cookies.Append(Cookie, user.Id + "." + WebEncoders.Base64UrlEncode(secret), cookie);
        return response;
    }

    private static async Task<IResult> RefreshAsync(HttpContext context, UserManager<ApplicationUser> users,
        SignInManager<ApplicationUser> signIn, TaskDbContext db, IOptionsMonitor<BearerTokenOptions> options)
    {
        if (!TryReadCookie(context, out var userId, out var session)) return Results.Unauthorized();

        var user = await users.FindByIdAsync(userId);
        if (user is null || !await signIn.CanSignInAsync(user)) return Results.Unauthorized();

        var record = await db.Set<IdentityUserToken<string>>().AsNoTracking()
            .SingleOrDefaultAsync(item => item.UserId == userId &&
                item.LoginProvider == Provider && item.Name == session, context.RequestAborted);
        if (!IsCurrent(record?.Value, await users.GetSecurityStampAsync(user))) return Results.Unauthorized();

        return await IssueAsync(user, session, signIn, options);
    }

    private static async Task<IResult> LogoutAsync(LogoutRequest request, HttpContext context, TaskDbContext db,
        IWebHostEnvironment environment)
    {
        if (TryReadCookie(context, out _, out var session) && session != request.SessionId)
            return Results.Conflict();
        await RemoveAsync(context, db);
        context.Response.Cookies.Delete(Cookie, CookieOptions(environment));
        return Results.NoContent();
    }

    private static async Task RemoveAsync(HttpContext context, TaskDbContext db)
    {
        if (TryReadCookie(context, out var userId, out var session))
        {
            await db.Set<IdentityUserToken<string>>().Where(item => item.UserId == userId &&
                item.LoginProvider == Provider && item.Name == session).ExecuteDeleteAsync(context.RequestAborted);
        }
    }

    private static async Task<IResult> IssueAsync(ApplicationUser user, string session,
        SignInManager<ApplicationUser> signIn, IOptionsMonitor<BearerTokenOptions> options)
    {
        var identity = await signIn.CreateUserPrincipalAsync(user);
        ((ClaimsIdentity)identity.Identity!).AddClaim(new Claim(Claim, session));
        var scheme = IdentityConstants.BearerScheme;
        var properties = new AuthenticationProperties { ExpiresUtc = DateTimeOffset.UtcNow.Add(AccessLifetime) };
        var accessToken = options.Get(scheme).BearerTokenProtector.Protect(new(identity, properties, scheme));
        return Results.Ok(new { sessionId = session, accessToken, expiresIn = (int)AccessLifetime.TotalSeconds });
    }

    private static CookieOptions CookieOptions(IWebHostEnvironment environment) => new()
    {
        HttpOnly = true,
        Secure = !environment.IsDevelopment(),
        SameSite = SameSiteMode.Strict,
        Path = Path,
        IsEssential = true
    };

    private static bool TryReadCookie(HttpContext context, out string userId, out string session)
    {
        userId = session = "";
        if (!context.Request.Cookies.TryGetValue(Cookie, out var cookie) || cookie.Length != 80) return false;
        var parts = cookie.Split('.', 2);
        if (parts.Length != 2 || !Guid.TryParseExact(parts[0], "D", out _)) return false;
        try
        {
            var secret = WebEncoders.Base64UrlDecode(parts[1]);
            if (secret.Length != 32) return false;
            userId = parts[0];
            session = Hash(secret);
            return true;
        }
        catch (FormatException)
        {
            return false;
        }
    }

    private static string Hash(byte[] secret) => Convert.ToHexString(SHA256.HashData(secret));

    private static string FormatExpiry(DateTimeOffset expiry) =>
        expiry.UtcTicks.ToString("D19", CultureInfo.InvariantCulture);

    private static bool IsCurrent(string? value, string? securityStamp)
    {
        return value is { Length: > 20 } && securityStamp is not null &&
            string.CompareOrdinal(value[..19], FormatExpiry(DateTimeOffset.UtcNow)) > 0 &&
            string.Equals(value[20..], securityStamp, StringComparison.Ordinal);
    }

    private sealed record LogoutRequest(string SessionId);

    private sealed record LoginRequest(string Email, string Password, bool RememberMe);
}
