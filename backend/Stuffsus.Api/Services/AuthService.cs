using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Stuffsus.Api.Data;

namespace Stuffsus.Api.Services;

public static class PasswordHelper
{
    private const int Iterations = 100_000;

    public static string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(
            password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return $"pbkdf2${Iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string password, string stored)
    {
        try
        {
            var parts = stored.Split('$');
            if (parts.Length != 4 || parts[0] != "pbkdf2") return false;
            var iterations = int.Parse(parts[1]);
            var salt = Convert.FromBase64String(parts[2]);
            var expected = Convert.FromBase64String(parts[3]);
            var actual = Rfc2898DeriveBytes.Pbkdf2(
                password, salt, iterations, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch { return false; }
    }
}

public static class PasswordPolicy
{
    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "password1", "password123", "12345678", "123456789", "1234567890",
        "qwerty123", "qwertyui", "admin123", "admin1234", "letmein1", "welcome1",
        "iloveyou", "abc12345", "11111111", "00000000", "changeme", "changeme1"
    };

    public const int MinLength = 8;

    public static bool IsWeak(string password) =>
        password.Length < MinLength || Common.Contains(password.Trim());
}

public class AuthService(AppDbContext db)
{
    // Sessions are stored hashed: a leaked database cannot be replayed as tokens.
    public static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public static string? RawToken(HttpContext ctx)
    {
        var header = ctx.Request.Headers.Authorization.FirstOrDefault();
        if (header is null || !header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return null;
        var token = header[7..].Trim();
        return token.Length == 0 ? null : token;
    }

    public string CreateSession(User user)
    {
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .Replace('+', '-').Replace('/', '_').TrimEnd('=');
        db.Sessions.Add(new LoginSession
        {
            Token = HashToken(token),
            UserId = user.Id,
            ExpiresAt = DateTime.UtcNow.AddDays(30)
        });
        return token;
    }

    public async Task<User?> ResolveAsync(HttpContext ctx)
    {
        var token = RawToken(ctx);
        if (token is null) return null;

        var hash = HashToken(token);
        var session = await db.Sessions
            .Include(s => s.User)
            .FirstOrDefaultAsync(s => s.Token == hash);
        if (session is null || session.ExpiresAt < DateTime.UtcNow || session.User is null || !session.User.IsActive)
            return null;
        return session.User;
    }

    public static bool IsAdmin(User? user) =>
        user is not null && user.Role.Equals("Admin", StringComparison.OrdinalIgnoreCase);

    public static string CartKey(User? user, HttpContext ctx)
    {
        if (user is not null) return $"user:{user.Id}";
        var headerKey = ctx.Request.Headers["X-Cart-Id"].FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(headerKey) && headerKey.Length <= 200) return "guest:" + headerKey;
        if (ctx.Request.Cookies.TryGetValue("stuffsus_cart", out var cookie) && !string.IsNullOrWhiteSpace(cookie))
            return "guest:" + cookie;
        return "anonymous";
    }
}
