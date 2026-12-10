using System.Globalization;
using System.Text;

namespace Stuffsus.Api.Services;

public static class SlugHelper
{
    /// <summary>Builds a URL-safe slug from a product name.</summary>
    public static string Create(string? value, string fallback = "product")
    {
        if (string.IsNullOrWhiteSpace(value)) return fallback;
        var normalized = value.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(normalized.Length);
        var lastDash = false;
        foreach (var ch in normalized)
        {
            var category = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (category is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark)
                continue;
            if (char.IsLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
                lastDash = false;
            }
            else if (!lastDash && sb.Length > 0)
            {
                sb.Append('-');
                lastDash = true;
            }
        }

        var slug = sb.ToString().Trim('-');
        if (slug.Length == 0) return fallback;
        if (slug.Length > 90) slug = slug[..90].Trim('-');
        return slug;
    }

    /// <summary>Returns a slug that does not collide with the supplied set.</summary>
    public static string Unique(string baseSlug, ISet<string> taken)
    {
        var slug = baseSlug;
        var index = 2;
        while (taken.Contains(slug))
        {
            var suffix = "-" + index++;
            var room = Math.Max(1, 90 - suffix.Length);
            slug = (baseSlug.Length > room ? baseSlug[..room].Trim('-') : baseSlug) + suffix;
        }
        return slug;
    }
}
