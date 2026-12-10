using System.Security.Cryptography;
using System.Text;

namespace Stuffsus.Api.Services;

/// <summary>Creates opaque password-reset tokens and hashes them for storage.</summary>
public static class PasswordResetHelper
{
    public static string CreateToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        return Convert.ToBase64String(bytes)
            .Replace('+', '-').Replace('/', '_').TrimEnd('=');
    }

    public static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
