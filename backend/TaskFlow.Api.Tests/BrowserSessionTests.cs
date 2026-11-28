using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

public class BrowserSessionTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CookieRenewalIsOptInPersistentAndLogoutRevokesTheSession(bool rememberMe)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InitializeDatabaseAsync();
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            HandleCookies = false
        });
        var email = "browser-session@example.test";
        const string password = "TestPassword123!";
        using var registration = await client.PostAsJsonAsync("/register", new { email, password });
        registration.EnsureSuccessStatusCode();

        using var login = await SendAsync(client, "login", new { email, password, rememberMe });
        login.EnsureSuccessStatusCode();
        var setCookie = Assert.Single(login.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/browser-session", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(rememberMe, setCookie.Contains("expires=", StringComparison.OrdinalIgnoreCase));
        var cookie = setCookie.Split(';')[0];
        var initial = await login.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(initial.TryGetProperty("refreshToken", out _));

        using var refreshed = await SendAsync(client, "refresh", new { }, cookie);
        refreshed.EnsureSuccessStatusCode();
        var session = await refreshed.Content.ReadFromJsonAsync<JsonElement>();
        var sessionId = initial.GetProperty("sessionId").GetString();
        Assert.Equal(sessionId, session.GetProperty("sessionId").GetString());
        var bearer = session.GetProperty("accessToken").GetString();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        using var account = await client.GetAsync("/api/account/me");
        account.EnsureSuccessStatusCode();
        Assert.Equal(email, (await account.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("email").GetString());

        using var wrongSession = await SendAsync(client, "logout", new { sessionId = "different" }, cookie);
        Assert.Equal(HttpStatusCode.Conflict, wrongSession.StatusCode);
        using var logout = await SendAsync(client, "logout", new { sessionId }, cookie);
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using var oldBearer = await client.GetAsync("/api/account/me");
        Assert.Equal(HttpStatusCode.Unauthorized, oldBearer.StatusCode);
        using var oldCookie = await SendAsync(client, "refresh", new { }, cookie);
        Assert.Equal(HttpStatusCode.Unauthorized, oldCookie.StatusCode);
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, string action, object body, string? cookie = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/browser-session/" + action);
        request.Headers.Add("X-TaskFlow-Session", "1");
        if (cookie is not null) request.Headers.Add("Cookie", cookie);
        request.Content = JsonContent.Create(body);
        return await client.SendAsync(request);
    }
}
