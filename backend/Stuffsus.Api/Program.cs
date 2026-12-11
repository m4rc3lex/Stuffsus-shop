using System.Globalization;
using System.Text;
using System.Text.Json;
using System.IO.Compression;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Stuffsus.Api;
using Stuffsus.Api.Data;
using Stuffsus.Api.Services;
using System.Threading.RateLimiting;

var envRoot = Environment.GetEnvironmentVariable("STUFFSUS_ROOT");
var startedAt = DateTime.UtcNow;
var repoRoot = string.IsNullOrWhiteSpace(envRoot)
    ? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", ".."))
    : Path.GetFullPath(envRoot);
var webRoot = Environment.GetEnvironmentVariable("STUFFSUS_WEBROOT") is { Length: > 0 } wr
    ? Path.GetFullPath(wr) : Path.Combine(repoRoot, "wwwroot");
var dataDir = Environment.GetEnvironmentVariable("STUFFSUS_DATA_DIR") is { Length: > 0 } dd
    ? Path.GetFullPath(dd) : Path.Combine(repoRoot, "backend", "Stuffsus.Api", "data");
Directory.CreateDirectory(dataDir);
var dbPath = Environment.GetEnvironmentVariable("STUFFSUS_DB") is { Length: > 0 } dbp
    ? Path.GetFullPath(dbp) : Path.Combine(dataDir, "stuffsus.db");
var backupsDir = Path.Combine(dataDir, "backups");
Directory.CreateDirectory(backupsDir);

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = repoRoot,
    WebRootPath = webRoot
});
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 120L * 1024 * 1024);
builder.Services.AddDbContext<AppDbContext>(o =>
    o.UseSqlite($"Data Source={dbPath}"));
builder.Services.AddScoped<AuthService>();
builder.Services.AddMemoryCache();
builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;
    o.Providers.Add<BrotliCompressionProvider>();
    o.Providers.Add<GzipCompressionProvider>();
    o.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(new[]
    {
        "application/json", "application/xml", "text/csv", "image/svg+xml"
    });
});
builder.Services.AddSingleton(sp => new EmailService(
    dataDir, sp.GetRequiredService<ILogger<EmailService>>()));
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.DictionaryKeyPolicy = JsonNamingPolicy.CamelCase;
});

// Restrict CORS to known storefront origins (same-origin requests do not need CORS).
var origins = (Environment.GetEnvironmentVariable("STUFFSUS_ORIGINS") ??
    "http://localhost:5080,http://127.0.0.1:5080")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddPolicy("app", p => p
    .WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

// Basic abuse protection for the sensitive endpoints.
static int EnvLimit(string name, int fallback) =>
    int.TryParse(Environment.GetEnvironmentVariable(name), out var value) && value > 0 ? value : fallback;
var authLimit = EnvLimit("STUFFSUS_RATE_AUTH", 120);
var checkoutLimit = EnvLimit("STUFFSUS_RATE_CHECKOUT", 60);
var uploadLimit = EnvLimit("STUFFSUS_RATE_UPLOAD", 30);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, token) =>
    {
        context.HttpContext.Response.ContentType = "application/json; charset=utf-8";
        await context.HttpContext.Response.WriteAsync(
            "{\"error\":\"Demasiadas solicitudes. Espera unos segundos e inténtalo de nuevo.\"}", token);
    };
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            Window = TimeSpan.FromMinutes(1),
            PermitLimit = authLimit,
            QueueLimit = 0
        }));
    options.AddPolicy("checkout", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            Window = TimeSpan.FromMinutes(1),
            PermitLimit = checkoutLimit,
            QueueLimit = 0
        }));
    options.AddPolicy("upload", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            Window = TimeSpan.FromMinutes(1),
            PermitLimit = uploadLimit,
            QueueLimit = 0
        }));
});

var app = builder.Build();

app.UseResponseCompression();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.EnsureCreated();
    EnsureExtraSchema(db).GetAwaiter().GetResult();
    Seeder.Seed(db);

    // Housekeeping: drop credentials that can never be used again.
    var now = DateTime.UtcNow;
    db.Sessions.Where(s => s.ExpiresAt < now).ExecuteDelete();
    db.PasswordResetTokens
        .Where(t => t.ExpiresAt < now || t.UsedAt != null)
        .ExecuteDelete();

    // WAL keeps readers running while a checkout writes; the busy timeout lets
    // concurrent writers queue instead of failing with SQLITE_BUSY.
    db.Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL;");
    db.Database.ExecuteSqlRaw("PRAGMA synchronous=NORMAL;");
    db.Database.ExecuteSqlRaw("PRAGMA busy_timeout=5000;");
}

// Batched upgrade for databases created before these features existed.
static async Task EnsureExtraSchema(AppDbContext db)
{
    var conn = db.Database.GetDbConnection();
    await conn.OpenAsync();

    async Task<bool> HasColumn(string table, string column)
    {
        using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT COUNT(*) FROM pragma_table_info('{table}') WHERE name = '{column}'";
        return Convert.ToInt32(await cmd.ExecuteScalarAsync()) > 0;
    }
    async Task<bool> AddColumn(string table, string column, string type, string defaultValue)
    {
#pragma warning disable EF1002 // table/column names are fixed literals from this method only
        if (await HasColumn(table, column)) return false;
        var sql = $"ALTER TABLE \"{table}\" ADD COLUMN \"{column}\" {type} NOT NULL DEFAULT {defaultValue}";
        await db.Database.ExecuteSqlRawAsync(sql.Replace("{", "{{").Replace("}", "}}"));
        return true;
#pragma warning restore EF1002
    }
    async Task<bool> AddNullableColumn(string table, string column, string type)
    {
#pragma warning disable EF1002 // table/column names are fixed literals from this method only
        if (await HasColumn(table, column)) return false;
        var sql = $"ALTER TABLE \"{table}\" ADD COLUMN \"{column}\" {type} NULL";
        await db.Database.ExecuteSqlRawAsync(sql.Replace("{", "{{").Replace("}", "}}"));
        return true;
#pragma warning restore EF1002
    }

    await AddColumn("Orders", "Subtotal", "TEXT", "'0'");
    await AddColumn("Orders", "Discount", "TEXT", "'0'");
    await AddColumn("Orders", "Shipping", "TEXT", "'0'");
    await AddColumn("Orders", "Tax", "TEXT", "'0'");
    await AddColumn("Orders", "CouponCode", "TEXT", "''");
    await AddColumn("Orders", "Carrier", "TEXT", "''");
    await AddColumn("Orders", "TrackingNumber", "TEXT", "''");
    await AddColumn("Orders", "Phone", "TEXT", "''");
    await AddColumn("Orders", "Country", "TEXT", "''");
    await AddColumn("Orders", "CustomerNote", "TEXT", "''");
    await AddColumn("Orders", "AdminNote", "TEXT", "''");
    // Very old databases may predate the newsletter table entirely.
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""NewsletterSubscribers"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_NewsletterSubscribers"" PRIMARY KEY AUTOINCREMENT,
        ""Email"" TEXT NOT NULL,
        ""CreatedAt"" TEXT NOT NULL)");
    await db.Database.ExecuteSqlRawAsync(
        @"DELETE FROM ""NewsletterSubscribers"" WHERE ""Id"" NOT IN (
            SELECT MIN(""Id"") FROM ""NewsletterSubscribers"" GROUP BY ""Email"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NewsletterSubscribers_Email"" ON ""NewsletterSubscribers"" (""Email"")");
    await AddColumn("NewsletterSubscribers", "Token", "TEXT", "''");
    await AddColumn("Users", "EmailVerified", "INTEGER", "0");
    await AddColumn("Users", "VerifyTokenHash", "TEXT", "''");
    await AddNullableColumn("Users", "VerifyTokenExpiresAt", "TEXT");
    // Accounts created before email verification existed keep working.
    await db.Database.ExecuteSqlRawAsync(
        @"UPDATE ""Users"" SET ""EmailVerified"" = 1 WHERE ""Role"" = 'Admin' AND ""EmailVerified"" = 0");
    await AddColumn("SiteSettings", "FreeShippingThreshold", "TEXT", "'50'");
    await AddColumn("SiteSettings", "ShippingFee", "TEXT", "'5.99'");
    await AddColumn("SiteSettings", "TaxRate", "TEXT", "'0'");
    await AddColumn("Products", "Slug", "TEXT", "''");
    await AddColumn("Categories", "Image", "TEXT", "''");
    await AddColumn("SiteSettings", "CurrencyRates", "TEXT",
        "'{\"USD\":1,\"EUR\":0.92,\"GBP\":0.79,\"JPY\":149,\"CAD\":1.36,\"AUD\":1.52}'");
    var addedBaseRating = await AddColumn("Products", "BaseRating", "REAL", "0");
    var addedBaseReviewCount = await AddColumn("Products", "BaseReviewCount", "INTEGER", "0");
    if (addedBaseRating || addedBaseReviewCount)
    {
        // Existing catalog ratings become the historical baseline that real
        // reviews are blended into.
        await db.Database.ExecuteSqlRawAsync(
            @"UPDATE ""Products"" SET ""BaseRating"" = ""Rating"", ""BaseReviewCount"" = ""ReviewCount""");
    }

    // Older orders predate the breakdown columns; keep their totals consistent.
    await db.Database.ExecuteSqlRawAsync(
        "UPDATE \"Orders\" SET \"Subtotal\" = \"Total\" WHERE \"Subtotal\" = 0 AND \"Total\" > 0");
    await db.Database.ExecuteSqlRawAsync(
        "UPDATE \"Categories\" SET \"Image\" = 'img/category.svg' WHERE \"Image\" = ''");
    // Give the demo categories a representative cover image (custom images are preserved).
    await db.Database.ExecuteSqlRawAsync(
        @"UPDATE ""Categories"" SET ""Image"" = CASE ""Name""
            WHEN 'Home' THEN 'img/product1.png'
            WHEN 'Phone' THEN 'img/product7.png'
            WHEN 'Music' THEN 'img/product2.png'
            WHEN 'Security' THEN 'img/product6.png'
            WHEN 'Games' THEN 'img/product5.png'
            WHEN 'Other' THEN 'img/product10.png'
            ELSE ""Image"" END
          WHERE ""Image"" = 'img/category.svg' OR ""Image"" = ''");

    // Backfill slugs for products created before SEO-friendly URLs existed.
    var missingSlugs = await db.Products.Where(p => p.Slug == "").ToListAsync();
    if (missingSlugs.Count > 0)
    {
        var taken = (await db.Products.Where(p => p.Slug != "").Select(p => p.Slug).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var product in missingSlugs)
        {
            product.Slug = SlugHelper.Unique(SlugHelper.Create(product.Name), taken);
            taken.Add(product.Slug);
        }
        await db.SaveChangesAsync();
    }
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_Products_Slug"" ON ""Products"" (""Slug"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""WishlistItems"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_WishlistItems"" PRIMARY KEY AUTOINCREMENT,
        ""Key"" TEXT NOT NULL,
        ""ProductId"" INTEGER NOT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_WishlistItems_Products_ProductId"" FOREIGN KEY (""ProductId"") REFERENCES ""Products"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(@"CREATE INDEX IF NOT EXISTS ""IX_WishlistItems_Key"" ON ""WishlistItems"" (""Key"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""Coupons"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_Coupons"" PRIMARY KEY AUTOINCREMENT,
        ""Code"" TEXT NOT NULL,
        ""Percent"" TEXT NOT NULL,
        ""Amount"" TEXT NOT NULL,
        ""MinSubtotal"" TEXT NOT NULL,
        ""FreeShipping"" INTEGER NOT NULL DEFAULT 0,
        ""ExpiresAt"" TEXT NULL,
        ""IsActive"" INTEGER NOT NULL,
        ""MaxUses"" INTEGER NOT NULL,
        ""UsedCount"" INTEGER NOT NULL)");
    await db.Database.ExecuteSqlRawAsync(@"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_Coupons_Code"" ON ""Coupons"" (""Code"")");
    await AddColumn("Coupons", "FreeShipping", "INTEGER", "0");
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""AuditLogs"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_AuditLogs"" PRIMARY KEY AUTOINCREMENT,
        ""Actor"" TEXT NOT NULL,
        ""Action"" TEXT NOT NULL,
        ""Entity"" TEXT NOT NULL,
        ""EntityId"" TEXT NOT NULL,
        ""Details"" TEXT NOT NULL,
        ""CreatedAt"" TEXT NOT NULL)");
    await db.Database.ExecuteSqlRawAsync(@"CREATE INDEX IF NOT EXISTS ""IX_AuditLogs_CreatedAt"" ON ""AuditLogs"" (""CreatedAt"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""PasswordResetTokens"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_PasswordResetTokens"" PRIMARY KEY AUTOINCREMENT,
        ""UserId"" INTEGER NOT NULL,
        ""TokenHash"" TEXT NOT NULL,
        ""ExpiresAt"" TEXT NOT NULL,
        ""UsedAt"" TEXT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_PasswordResetTokens_Users_UserId"" FOREIGN KEY (""UserId"") REFERENCES ""Users"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(@"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_PasswordResetTokens_TokenHash"" ON ""PasswordResetTokens"" (""TokenHash"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE INDEX IF NOT EXISTS ""IX_PasswordResetTokens_UserId"" ON ""PasswordResetTokens"" (""UserId"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""Reviews"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_Reviews"" PRIMARY KEY AUTOINCREMENT,
        ""ProductId"" INTEGER NOT NULL,
        ""UserId"" INTEGER NULL,
        ""AuthorName"" TEXT NOT NULL,
        ""Title"" TEXT NOT NULL,
        ""Body"" TEXT NOT NULL,
        ""Rating"" INTEGER NOT NULL,
        ""IsApproved"" INTEGER NOT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        ""ModeratedAt"" TEXT NULL,
        CONSTRAINT ""FK_Reviews_Products_ProductId"" FOREIGN KEY (""ProductId"") REFERENCES ""Products"" (""Id"") ON DELETE CASCADE,
        CONSTRAINT ""FK_Reviews_Users_UserId"" FOREIGN KEY (""UserId"") REFERENCES ""Users"" (""Id"") ON DELETE SET NULL)");
    await db.Database.ExecuteSqlRawAsync(@"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_Reviews_ProductId_UserId"" ON ""Reviews"" (""ProductId"", ""UserId"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE INDEX IF NOT EXISTS ""IX_Reviews_IsApproved_CreatedAt"" ON ""Reviews"" (""IsApproved"", ""CreatedAt"")");

    // Unsubscribe links need an opaque token per subscriber. Backfill rows that
    // predate it before enforcing uniqueness.
    var missingTokens = await db.NewsletterSubscribers.Where(n => n.Token == "").ToListAsync();
    if (missingTokens.Count > 0)
    {
        foreach (var subscriber in missingTokens)
            subscriber.Token = PasswordResetHelper.CreateToken();
        await db.SaveChangesAsync();
    }
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NewsletterSubscribers_Token"" ON ""NewsletterSubscribers"" (""Token"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""OrderEvents"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_OrderEvents"" PRIMARY KEY AUTOINCREMENT,
        ""OrderId"" INTEGER NOT NULL,
        ""Status"" TEXT NOT NULL,
        ""Note"" TEXT NOT NULL,
        ""Actor"" TEXT NOT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_OrderEvents_Orders_OrderId"" FOREIGN KEY (""OrderId"") REFERENCES ""Orders"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_OrderEvents_OrderId"" ON ""OrderEvents"" (""OrderId"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""Addresses"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_Addresses"" PRIMARY KEY AUTOINCREMENT,
        ""UserId"" INTEGER NOT NULL,
        ""Label"" TEXT NOT NULL,
        ""Recipient"" TEXT NOT NULL,
        ""Phone"" TEXT NOT NULL,
        ""Line1"" TEXT NOT NULL,
        ""City"" TEXT NOT NULL,
        ""Zip"" TEXT NOT NULL,
        ""Country"" TEXT NOT NULL,
        ""IsDefault"" INTEGER NOT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_Addresses_Users_UserId"" FOREIGN KEY (""UserId"") REFERENCES ""Users"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Addresses_UserId"" ON ""Addresses"" (""UserId"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""StockNotifications"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_StockNotifications"" PRIMARY KEY AUTOINCREMENT,
        ""ProductId"" INTEGER NOT NULL,
        ""Email"" TEXT NOT NULL,
        ""NotifiedAt"" TEXT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_StockNotifications_Products_ProductId"" FOREIGN KEY (""ProductId"") REFERENCES ""Products"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE UNIQUE INDEX IF NOT EXISTS ""IX_StockNotifications_ProductId_Email"" ON ""StockNotifications"" (""ProductId"", ""Email"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_StockNotifications_NotifiedAt"" ON ""StockNotifications"" (""NotifiedAt"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""ContactMessages"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_ContactMessages"" PRIMARY KEY AUTOINCREMENT,
        ""Name"" TEXT NOT NULL,
        ""Email"" TEXT NOT NULL,
        ""Subject"" TEXT NOT NULL,
        ""Body"" TEXT NOT NULL,
        ""Reply"" TEXT NOT NULL DEFAULT '',
        ""RepliedAt"" TEXT NULL,
        ""IsRead"" INTEGER NOT NULL,
        ""CreatedAt"" TEXT NOT NULL)");
    await AddColumn("ContactMessages", "Reply", "TEXT", "''");
    await AddNullableColumn("ContactMessages", "RepliedAt", "TEXT");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_ContactMessages_IsRead_CreatedAt"" ON ""ContactMessages"" (""IsRead"", ""CreatedAt"")");

    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""ReturnRequests"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_ReturnRequests"" PRIMARY KEY AUTOINCREMENT,
        ""OrderId"" INTEGER NOT NULL,
        ""Email"" TEXT NOT NULL,
        ""Status"" TEXT NOT NULL,
        ""Reason"" TEXT NOT NULL,
        ""AdminNote"" TEXT NOT NULL,
        ""RefundAmount"" TEXT NOT NULL,
        ""CreatedAt"" TEXT NOT NULL,
        ""UpdatedAt"" TEXT NOT NULL,
        CONSTRAINT ""FK_ReturnRequests_Orders_OrderId"" FOREIGN KEY (""OrderId"") REFERENCES ""Orders"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_ReturnRequests_OrderId"" ON ""ReturnRequests"" (""OrderId"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_ReturnRequests_Status_CreatedAt"" ON ""ReturnRequests"" (""Status"", ""CreatedAt"")");
    await db.Database.ExecuteSqlRawAsync(@"CREATE TABLE IF NOT EXISTS ""ReturnItems"" (
        ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_ReturnItems"" PRIMARY KEY AUTOINCREMENT,
        ""ReturnRequestId"" INTEGER NOT NULL,
        ""OrderItemId"" INTEGER NOT NULL,
        ""ProductId"" INTEGER NOT NULL,
        ""ProductName"" TEXT NOT NULL,
        ""UnitPrice"" TEXT NOT NULL,
        ""Quantity"" INTEGER NOT NULL,
        CONSTRAINT ""FK_ReturnItems_ReturnRequests_ReturnRequestId"" FOREIGN KEY (""ReturnRequestId"") REFERENCES ""ReturnRequests"" (""Id"") ON DELETE CASCADE)");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_ReturnItems_ReturnRequestId"" ON ""ReturnItems"" (""ReturnRequestId"")");

    // Existing orders get a first timeline entry so the history is never empty.
    await db.Database.ExecuteSqlRawAsync(
        @"INSERT INTO ""OrderEvents"" (""OrderId"", ""Status"", ""Note"", ""Actor"", ""CreatedAt"")
          SELECT o.""Id"", o.""Status"", 'Estado inicial', 'system', o.""CreatedAt""
          FROM ""Orders"" o
          WHERE NOT EXISTS (SELECT 1 FROM ""OrderEvents"" e WHERE e.""OrderId"" = o.""Id"")");

    // Hot paths: storefront catalog filters, order lookup by email, admin dashboards.
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Products_IsActive_CategoryId_Price"" ON ""Products"" (""IsActive"", ""CategoryId"", ""Price"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Products_IsActive_Rating"" ON ""Products"" (""IsActive"", ""Rating"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Products_Slug"" ON ""Products"" (""Slug"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Orders_Email"" ON ""Orders"" (""Email"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Orders_Status_CreatedAt"" ON ""Orders"" (""Status"", ""CreatedAt"")");
    await db.Database.ExecuteSqlRawAsync(
        @"CREATE INDEX IF NOT EXISTS ""IX_Reviews_ProductId_IsApproved"" ON ""Reviews"" (""ProductId"", ""IsApproved"")");
    await conn.CloseAsync();
}

// ── Security headers ────────────────────────────────────────────────────────
app.Use(async (ctx, next) =>
{
    var headers = ctx.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "SAMEORIGIN";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=(), payment=()";
    headers["Content-Security-Policy"] =
        "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; " +
        "img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
        "connect-src 'self'; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'";
    if (ctx.Request.IsHttps)
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    await next();
});

app.UseCors("app");
app.UseRateLimiter();
app.UseDefaultFiles();
app.UseStaticFiles();

// Friendly 404 for pages, JSON errors stay untouched for /api.
app.UseStatusCodePages(async context =>
{
    var response = context.HttpContext.Response;
    var request = context.HttpContext.Request;
    if (response.StatusCode != StatusCodes.Status404NotFound ||
        request.Path.StartsWithSegments("/api")) return;
    // Only serve the HTML page for document requests, not for missing assets.
    if (Path.HasExtension(request.Path.Value) &&
        !request.Path.Value!.EndsWith(".html", StringComparison.OrdinalIgnoreCase)) return;
    var notFound = Path.Combine(webRoot, "404.html");
    if (!File.Exists(notFound)) return;
    response.ContentType = "text/html; charset=utf-8";
    await response.SendFileAsync(notFound);
});

// ── Helpers ──────────────────────────────────────────────────────────────────

static string? Clean(string? value) =>
    string.IsNullOrWhiteSpace(value) ? null : value.Trim();

static bool IsEmail(string? value) =>
    value is not null && System.Text.RegularExpressions.Regex.IsMatch(
        value, @"^[^\s@]+@[^\s@]+\.[^\s@]+$");

static string PublicOrigin(HttpContext ctx)
{
    var configured = Environment.GetEnvironmentVariable("STUFFSUS_PUBLIC_URL")?.Trim();
    return string.IsNullOrWhiteSpace(configured)
        ? $"{ctx.Request.Scheme}://{ctx.Request.Host}"
        : configured.TrimEnd('/');
}

static IResult Err(string message, int status = 400) =>
    Results.Json(new ApiError { Error = message }, statusCode: status);

static ProductDto ToDto(Product p) => new(
    p.Id, p.Name, p.Description, p.Price, p.OldPrice, p.Image,
    p.CategoryId, p.Category?.Name ?? "Other", p.Rating, p.ReviewCount,
    p.Stock, p.Featured, p.IsActive, p.Slug);

static ReviewDto ToReviewDto(Review r, int? userId) => new(
    r.Id, r.ProductId, r.AuthorName, r.Rating, r.Title, r.Body,
    r.IsApproved, r.CreatedAt, userId is not null && r.UserId == userId);

static async Task RecalculateProductRatingAsync(AppDbContext db, int productId)
{
    var product = await db.Products.FirstOrDefaultAsync(p => p.Id == productId);
    if (product is null) return;
    var ratings = await db.Reviews
        .Where(r => r.ProductId == productId && r.IsApproved)
        .Select(r => r.Rating)
        .ToListAsync();
    var baseCount = Math.Max(0, product.BaseReviewCount);
    var baseRating = Math.Clamp(product.BaseRating, 0, 5);
    if (ratings.Count == 0)
    {
        product.Rating = Math.Round(baseRating, 1);
        product.ReviewCount = baseCount;
        return;
    }
    var total = baseRating * baseCount + ratings.Sum();
    var count = baseCount + ratings.Count;
    product.Rating = Math.Round(total / count, 1);
    product.ReviewCount = count;
}

static UserDto ToUserDto(User u) => new(u.Id, u.Name, u.Email, u.Role, u.IsActive, u.CreatedAt, u.EmailVerified);

static string IssueVerificationToken(User user)
{
    var token = PasswordResetHelper.CreateToken();
    user.VerifyTokenHash = PasswordResetHelper.HashToken(token);
    user.VerifyTokenExpiresAt = DateTime.UtcNow.AddDays(3);
    return token;
}

static OrderItemDto ToOrderItemDto(OrderItem i) =>
    new(i.Id, i.ProductId, i.ProductName, i.Image, i.UnitPrice, i.Quantity);

static OrderEventDto ToOrderEventDto(OrderEvent e) =>
    new(e.Id, e.Status, e.Note, e.Actor, e.CreatedAt);

static ReturnItemDto ToReturnItemDto(ReturnItem i) =>
    new(i.Id, i.OrderItemId, i.ProductId, i.ProductName, i.UnitPrice, i.Quantity,
        Math.Round(i.UnitPrice * i.Quantity, 2));

static ReturnDto ToReturnDto(ReturnRequest r, Order? order = null)
{
    var o = order ?? r.Order;
    // AdminNote is internal: customer-facing payloads always leave it blank.
    return new ReturnDto(
        r.Id, r.OrderId, o?.Number ?? "", o?.CustomerName ?? "", r.Email,
        r.Status, r.Reason, "", r.RefundAmount, r.CreatedAt, r.UpdatedAt,
        r.Items.OrderBy(i => i.Id).Select(ToReturnItemDto).ToList());
}

static AdminReturnDto ToAdminReturnDto(ReturnRequest r) => new(
    r.Id, r.OrderId, r.Order?.Number ?? "", r.Order?.CustomerName ?? "", r.Email,
    r.Status, r.Reason, r.AdminNote, r.RefundAmount, r.Order?.Status ?? "",
    r.CreatedAt, r.UpdatedAt, r.Items.OrderBy(i => i.Id).Select(ToReturnItemDto).ToList());

// Shared by the signed-in endpoint and the public number+email endpoint.
static async Task<IResult> CreateReturnAsync(
    AppDbContext db, EmailService mailer, Order order, CreateReturnRequest body,
    User? auditUser, string actor, string origin, ILogger logger)
{
    if (!order.Status.Equals("Delivered", StringComparison.OrdinalIgnoreCase))
        return Err("Solo puedes solicitar una devolución de un pedido entregado.", 409);
    if (order.Returns.Any(r => r.Status is "Requested" or "Approved" or "Refunded"))
        return Err("Ya hay una devolución activa para este pedido.", 409);

    var deliveredAt = order.Events
        .Where(e => e.Status.Equals("Delivered", StringComparison.OrdinalIgnoreCase))
        .OrderByDescending(e => e.Id).Select(e => (DateTime?)e.CreatedAt).FirstOrDefault()
        ?? order.CreatedAt;
    if ((DateTime.UtcNow - deliveredAt).TotalDays > 30)
        return Err("El plazo de 30 días para devolver este pedido ha terminado.", 409);

    var reason = Clean(body.Reason);
    if (reason is null || reason.Length < 5)
        return Err("Cuéntanos el motivo de la devolución (mínimo 5 caracteres).");
    if (reason.Length > 1000) reason = reason[..1000];
    var requested = body.Items?.Where(i => i.Quantity > 0).ToList();
    if (requested is null || requested.Count == 0)
        return Err("Selecciona al menos un producto para devolver.");
    if (requested.Count > 50) return Err("Demasiadas líneas en la devolución.");

    var ret = new ReturnRequest
    {
        OrderId = order.Id,
        Email = order.Email,
        Status = "Requested",
        Reason = reason
    };
    foreach (var group in requested.GroupBy(i => i.OrderItemId))
    {
        var line = order.Items.FirstOrDefault(i => i.Id == group.Key);
        if (line is null) return Err("Uno de los productos no pertenece a este pedido.");
        var quantity = group.Sum(i => i.Quantity);
        if (quantity < 1 || quantity > line.Quantity)
            return Err($"Cantidad no válida para {line.ProductName}.");
        ret.Items.Add(new ReturnItem
        {
            OrderItemId = line.Id,
            ProductId = line.ProductId,
            ProductName = line.ProductName,
            UnitPrice = line.UnitPrice,
            Quantity = quantity
        });
    }
    ret.RefundAmount = Math.Round(ret.Items.Sum(i => i.UnitPrice * i.Quantity), 2);
    db.ReturnRequests.Add(ret);
    AddOrderEvent(order, "Return requested",
        "Devolución solicitada: " + string.Join(", ", ret.Items.Select(i =>
            i.Quantity + " × " + i.ProductName)), actor);
    Audit(db, auditUser, "return-request", "order", order.Id,
        order.Number + ": devolución de " + ret.Items.Count + " línea(s) por " +
        ret.RefundAmount.ToString("0.00", CultureInfo.InvariantCulture));
    await db.SaveChangesAsync();

    try
    {
        var (subject, html) = EmailTemplates.ReturnRequested(ret, order, origin);
        await mailer.SendAsync(order.Email, subject, html);
    }
    catch (Exception ex)
    {
        logger.LogWarning(ex, "No se pudo enviar el email de devolución {Id}.", ret.Id);
    }
    try
    {
        var site = await db.SiteSettings.FirstAsync(s => s.Id == 1);
        var (subject, html) = EmailTemplates.ReturnNotification(ret, order, origin);
        await mailer.SendAsync(site.ContactEmail, subject, html);
    }
    catch (Exception ex)
    {
        logger.LogWarning(ex, "No se pudo notificar la devolución {Id} a la tienda.", ret.Id);
    }
    return Results.Ok(ToReturnDto(ret, order));
}

static OrderDto ToOrderDto(Order o) => new(
    o.Id, o.Number, o.CustomerName, o.Email, o.Address, o.City, o.Zip,
    o.PaymentMethod, o.Subtotal, o.Discount, o.Shipping, o.Tax, o.Total,
    o.CouponCode, o.Status, o.Carrier, o.TrackingNumber,
    o.Phone, o.Country, o.CustomerNote, o.AdminNote, o.CreatedAt,
    o.Items.Select(ToOrderItemDto).ToList(),
    o.Events.OrderBy(e => e.Id).Select(ToOrderEventDto).ToList(),
    o.Returns.OrderByDescending(r => r.Id).Select(r => ToReturnDto(r, o)).ToList());

static AddressDto ToAddressDto(Address a) => new(
    a.Id, a.Label, a.Recipient, a.Phone, a.Line1, a.City, a.Zip, a.Country, a.IsDefault);

static ContactMessageDto ToContactDto(ContactMessage m) => new(
    m.Id, m.Name, m.Email, m.Subject, m.Body, m.Reply, m.RepliedAt, m.IsRead, m.CreatedAt);

static void AddOrderEvent(Order order, string status, string note, string actor) =>
    order.Events.Add(new OrderEvent
    {
        Status = status,
        Note = note.Length > 300 ? note[..300] : note,
        Actor = actor
    });

static async Task NotifyRestockedAsync(
    AppDbContext db, EmailService mailer, Product product, string origin)
{
    if (product.Stock <= 0) return;
    var pending = await db.StockNotifications
        .Where(n => n.ProductId == product.Id && n.NotifiedAt == null)
        .ToListAsync();
    if (pending.Count == 0) return;
    var (subject, html) = EmailTemplates.BackInStock(product, origin);
    foreach (var notification in pending)
    {
        try
        {
            await mailer.SendAsync(notification.Email, subject, html);
            notification.NotifiedAt = DateTime.UtcNow;
        }
        catch { /* keep it pending so a later restock retries */ }
    }
    await db.SaveChangesAsync();
}

static Dictionary<string, decimal> ParseRates(string? json)
{
    var defaults = new Dictionary<string, decimal>
    {
        ["USD"] = 1m, ["EUR"] = 0.92m, ["GBP"] = 0.79m,
        ["JPY"] = 149m, ["CAD"] = 1.36m, ["AUD"] = 1.52m
    };
    if (string.IsNullOrWhiteSpace(json)) return defaults;
    try
    {
        var stored = JsonSerializer.Deserialize<Dictionary<string, decimal>>(json);
        if (stored is null) return defaults;
        foreach (var pair in stored)
            if (pair.Value > 0 && defaults.ContainsKey(pair.Key))
                defaults[pair.Key] = pair.Value;
    }
    catch (JsonException) { /* keep defaults when the stored value is corrupt */ }
    return defaults;
}

static SiteDto ToSiteDto(SiteSettings s) => new(
    s.Brand, s.Tagline, s.HeaderWord, s.CtaHeading, s.CtaTitle, s.CtaText,
    s.FooterCopyright, s.ContactEmail, s.SupportText,
    s.FreeShippingThreshold, s.ShippingFee, s.TaxRate, ParseRates(s.CurrencyRates));

async Task<string> UniqueProductSlug(AppDbContext db, string name, int? excludeId = null)
{
    var query = db.Products.AsQueryable();
    if (excludeId.HasValue) query = query.Where(p => p.Id != excludeId.Value);
    var taken = (await query.Select(p => p.Slug).ToListAsync()).ToHashSet(StringComparer.OrdinalIgnoreCase);
    return SlugHelper.Unique(SlugHelper.Create(name), taken);
}

static CartDto ToCartDto(Cart? cart)
{
    var items = cart?.Items
        .Where(i => i.Product is not null)
        .Select(i => new CartItemDto(
            i.ProductId, i.Product!.Name, i.Product.Price, i.Product.Image,
            i.Quantity, i.Product.Price * i.Quantity))
        .ToList() ?? new List<CartItemDto>();
    return new CartDto(items, items.Sum(i => i.Quantity), items.Sum(i => i.Subtotal));
}

async Task<Cart> GetOrCreateCart(AppDbContext db, string key)
{
    var cart = await db.Carts.Include(c => c.Items).ThenInclude(i => i.Product)
        .FirstOrDefaultAsync(c => c.Key == key);
    if (cart is null)
    {
        cart = new Cart { Key = key };
        db.Carts.Add(cart);
        await db.SaveChangesAsync();
    }
    return cart;
}

async Task<string> CartKeyOf(HttpContext ctx, AuthService auth)
{
    var user = await auth.ResolveAsync(ctx);
    return AuthService.CartKey(user, ctx);
}

async Task<bool> IsAdminAsync(HttpContext ctx, AuthService auth) =>
    AuthService.IsAdmin(await auth.ResolveAsync(ctx));

async Task<User?> AdminUserAsync(HttpContext ctx, AuthService auth)
{
    var user = await auth.ResolveAsync(ctx);
    return AuthService.IsAdmin(user) ? user : null;
}

static void Audit(AppDbContext db, User? actor, string action, string entity, object? entityId, string details) =>
    db.AuditLogs.Add(new AuditLog
    {
        Actor = actor?.Email ?? "system",
        Action = action,
        Entity = entity,
        EntityId = entityId?.ToString() ?? "",
        Details = details.Length > 500 ? details[..500] : details
    });

static string CsvField(object? value)
{
    var text = value switch
    {
        null => "",
        DateTime d => d.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        decimal m => m.ToString("0.00", CultureInfo.InvariantCulture),
        bool b => b ? "yes" : "no",
        _ => value.ToString() ?? ""
    };
    // Neutralise spreadsheet formula injection (=SUM, +cmd, -1+1, @IMPORT).
    if (text.Length > 0 && "=+-@\t\r".Contains(text[0]) && value is not decimal)
        text = "'" + text;
    if (text.Contains('"') || text.Contains(',') || text.Contains('\n') || text.Contains('\r'))
        text = "\"" + text.Replace("\"", "\"\"") + "\"";
    return text;
}

static string ToCsv(IEnumerable<string> headers, IEnumerable<IEnumerable<object?>> rows)
{
    var sb = new StringBuilder();
    sb.AppendLine(string.Join(",", headers.Select(CsvField)));
    foreach (var row in rows) sb.AppendLine(string.Join(",", row.Select(CsvField)));
    return sb.ToString();
}

// Trust the file signature instead of the extension supplied by the client.
static string? SniffImageExtension(byte[] header)
{
    if (header.Length >= 8 &&
        header[0] == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47 &&
        header[4] == 0x0D && header[5] == 0x0A && header[6] == 0x1A && header[7] == 0x0A)
        return ".png";
    if (header.Length >= 3 && header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF)
        return ".jpg";
    if (header.Length >= 6)
    {
        var gif = Encoding.ASCII.GetString(header, 0, 6);
        if (gif is "GIF87a" or "GIF89a") return ".gif";
    }
    if (header.Length >= 12 &&
        Encoding.ASCII.GetString(header, 0, 4) == "RIFF" &&
        Encoding.ASCII.GetString(header, 8, 4) == "WEBP")
        return ".webp";
    return null;
}

static async Task ApplyOrderStatusAsync(AppDbContext db, Order order, string status)
{
    var wasCancelled = order.Status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase);
    var isCancelled = status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase);
    order.Status = status;
    if (wasCancelled == isCancelled) return;

    var coupon = string.IsNullOrEmpty(order.CouponCode) ? null :
        await db.Coupons.FirstOrDefaultAsync(c => c.Code == order.CouponCode);
    foreach (var item in order.Items)
    {
        var product = await db.Products.FindAsync(item.ProductId);
        if (product is null) continue;
        product.Stock = isCancelled
            ? product.Stock + item.Quantity
            : Math.Max(0, product.Stock - item.Quantity);
    }
    if (coupon is not null)
    {
        coupon.UsedCount = isCancelled
            ? Math.Max(0, coupon.UsedCount - 1)
            : coupon.UsedCount + 1;
    }
}

static async Task<string> NextOrderNumber(AppDbContext db)
{
    var last = await db.Orders.OrderByDescending(o => o.Id)
        .Select(o => o.Number).FirstOrDefaultAsync();
    var seq = 1001;
    if (!string.IsNullOrEmpty(last) && int.TryParse(last.Split('-').Last(), out var n)) seq = n + 1;
    return $"SS-{seq}";
}

static async Task<QuoteDto> CalculateQuote(AppDbContext db, decimal subtotal, string? code)
{
    Coupon? coupon = null;
    string? error = null;
    if (!string.IsNullOrWhiteSpace(code))
    {
        var normalized = code.Trim().ToUpperInvariant();
        coupon = await db.Coupons.FirstOrDefaultAsync(c => c.Code == normalized);
        if (coupon is null || !coupon.IsActive ||
            (coupon.ExpiresAt.HasValue && coupon.ExpiresAt.Value < DateTime.UtcNow) ||
            (coupon.MaxUses > 0 && coupon.UsedCount >= coupon.MaxUses) ||
            subtotal < coupon.MinSubtotal)
        {
            error = "Cupón no válido, caducado o no aplicable a este importe.";
            coupon = null;
        }
    }
    var discount = coupon is null ? 0m :
        Math.Min(subtotal, coupon.Percent > 0
            ? Math.Round(subtotal * coupon.Percent / 100m, 2)
            : coupon.Amount);
    var afterDiscount = subtotal - discount;
    var site = await db.SiteSettings.FirstAsync(s => s.Id == 1);
    var shipping = coupon?.FreeShipping == true || afterDiscount <= 0 ||
        afterDiscount >= site.FreeShippingThreshold ? 0m : site.ShippingFee;
    var tax = Math.Round(afterDiscount * site.TaxRate, 2);
    return new QuoteDto(subtotal, discount, shipping, tax,
        Math.Round(afterDiscount + shipping + tax, 2), coupon?.Code, error);
}

// ── Public catalog ───────────────────────────────────────────────────────────

var api = app.MapGroup("/api");

api.MapGet("/health", async Task<IResult> (AppDbContext db) =>
{
    var dbOk = false;
    try { dbOk = await db.Database.CanConnectAsync(); } catch { /* reported below */ }
    var version = typeof(AuthService).Assembly.GetName().Version?.ToString() ?? "1.0";
    var payload = new
    {
        status = dbOk ? "ok" : "degraded",
        database = dbOk,
        version,
        uptimeSeconds = (long)Math.Max(0, (DateTime.UtcNow - startedAt).TotalSeconds),
        time = DateTime.UtcNow
    };
    return Results.Json(payload, statusCode: dbOk ? 200 : 503);
});

// ── SEO: robots & sitemap ───────────────────────────────────────────────────

app.MapGet("/robots.txt", (HttpContext ctx) =>
{
    var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
    var body = string.Join('\n',
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin.html",
        "Disallow: /login.html",
        "Disallow: /verify.html",
        "Disallow: /unsubscribe.html",
        "Disallow: /api/",
        "",
        "Sitemap: " + origin + "/sitemap.xml",
        "");
    ctx.Response.Headers.CacheControl = "public, max-age=86400";
    return Results.Text(body, "text/plain; charset=utf-8");
});

app.MapGet("/sitemap.xml", async Task<IResult> (HttpContext ctx, AppDbContext db) =>
{
    var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
    var today = DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    var categories = await db.Categories.Where(c => c.IsActive)
        .OrderBy(c => c.SortOrder).ToListAsync();
    var products = await db.Products.Where(p => p.IsActive && p.Slug != "")
        .OrderByDescending(p => p.Id).ToListAsync();
    var sb = new StringBuilder();
    sb.AppendLine("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
    sb.AppendLine("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
    void Add(string loc, string changefreq, string priority)
    {
        sb.AppendLine("  <url>");
        sb.AppendLine("    <loc>" + System.Net.WebUtility.HtmlEncode(origin + loc) + "</loc>");
        sb.AppendLine("    <lastmod>" + today + "</lastmod>");
        sb.AppendLine("    <changefreq>" + changefreq + "</changefreq>");
        sb.AppendLine("    <priority>" + priority + "</priority>");
        sb.AppendLine("  </url>");
    }
    Add("/", "daily", "1.0");
    Add("/legal.html", "monthly", "0.4");
    Add("/contact.html", "monthly", "0.5");
    Add("/track.html", "monthly", "0.3");
    foreach (var category in categories)
        Add("/?category=" + Uri.EscapeDataString(category.Name), "weekly", "0.8");
    foreach (var product in products)
        Add("/p/" + Uri.EscapeDataString(product.Slug), "weekly", "0.6");
    sb.AppendLine("</urlset>");
    ctx.Response.Headers.CacheControl = "public, max-age=3600";
    return Results.Text(sb.ToString(), "application/xml; charset=utf-8");
});

// Server-rendered product page: crawlers and link previews get the real title,
// description, image, canonical URL and JSON-LD without running JavaScript.
app.MapGet("/p/{slug}", async Task<IResult> (HttpContext ctx, AppDbContext db, string slug) =>
{
    var product = await db.Products.AsNoTracking().Include(p => p.Category)
        .FirstOrDefaultAsync(p => p.Slug == slug && p.IsActive);
    if (product is null)
    {
        var notFoundPath = Path.Combine(webRoot, "404.html");
        var notFound = File.Exists(notFoundPath)
            ? await File.ReadAllTextAsync(notFoundPath)
            : "<!DOCTYPE html><html lang=\"en\"><head><title>Not found</title></head><body><h1>404</h1></body></html>";
        ctx.Response.StatusCode = 404;
        return Results.Content(notFound, "text/html; charset=utf-8");
    }

    var site = await db.SiteSettings.AsNoTracking().FirstAsync(s => s.Id == 1);
    var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
    var canonical = origin + "/p/" + Uri.EscapeDataString(product.Slug);
    var title = $"{product.Name} — {site.Brand}";
    var summary = product.Description.Length > 160
        ? product.Description[..157].TrimEnd() + "…"
        : product.Description;
    var image = new Uri(new Uri(origin + "/"), product.Image.TrimStart('/')).ToString();
    var price = product.Price.ToString("0.00", CultureInfo.InvariantCulture);

    var structured = JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["@context"] = "https://schema.org",
        ["@type"] = "Product",
        ["name"] = product.Name,
        ["description"] = product.Description,
        ["image"] = image,
        ["sku"] = "SS-" + product.Id,
        ["category"] = product.Category?.Name,
        ["brand"] = new Dictionary<string, object?> { ["@type"] = "Brand", ["name"] = site.Brand },
        ["aggregateRating"] = product.ReviewCount > 0 ? new Dictionary<string, object?>
        {
            ["@type"] = "AggregateRating",
            ["ratingValue"] = Math.Round(product.Rating, 2).ToString("0.0#", CultureInfo.InvariantCulture),
            ["reviewCount"] = product.ReviewCount
        } : null,
        ["offers"] = new Dictionary<string, object?>
        {
            ["@type"] = "Offer",
            ["url"] = canonical,
            ["price"] = price,
            ["priceCurrency"] = "USD",
            ["availability"] = product.Stock > 0
                ? "https://schema.org/InStock" : "https://schema.org/OutOfStock"
        }
    }).Replace("</", "<\\/");

    static string Enc(string value) => System.Net.WebUtility.HtmlEncode(value);

    var html = await File.ReadAllTextAsync(Path.Combine(webRoot, "index.html"));
    html = html
        .Replace("<title>Stuffsus — Give All You Need</title>", "<title>" + Enc(title) + "</title>")
        .Replace("content=\"Stuffsus — everything you need for home, phone, music, gaming and security.\"",
            "content=\"" + Enc(summary) + "\"")
        .Replace("<meta property=\"og:title\" content=\"Stuffsus — Give All You Need\">",
            "<meta property=\"og:title\" content=\"" + Enc(title) + "\">")
        .Replace("<meta property=\"og:description\" content=\"Everything you need for home, phone, music, gaming and security.\">",
            "<meta property=\"og:description\" content=\"" + Enc(summary) + "\">" +
            "<meta property=\"og:type\" content=\"product\">" +
            "<meta property=\"og:url\" content=\"" + Enc(canonical) + "\">")
        .Replace("<meta property=\"og:image\" content=\"/img/product1.png\">",
            "<meta property=\"og:image\" content=\"" + Enc(image) + "\">")
        .Replace("<meta name=\"twitter:title\" content=\"Stuffsus — Give All You Need\">",
            "<meta name=\"twitter:title\" content=\"" + Enc(title) + "\">")
        .Replace("<meta name=\"twitter:description\" content=\"Everything you need for home, phone, music, gaming and security.\">",
            "<meta name=\"twitter:description\" content=\"" + Enc(summary) + "\">" +
            "<meta name=\"twitter:image\" content=\"" + Enc(image) + "\">")
        .Replace("<link rel=\"canonical\" id=\"canonical-link\" href=\"/\">",
            "<link rel=\"canonical\" id=\"canonical-link\" href=\"" + Enc(canonical) + "\">")
        .Replace("</head>",
            "<script type=\"application/ld+json\" id=\"product-jsonld\">" + structured + "</script>\n</head>")
        .Replace("<a class=\"skip-link\" href=\"#shop-products\">Skip to products</a>",
            "<a class=\"skip-link\" href=\"#shop-products\">Skip to products</a>\n" +
            "<noscript><main style=\"max-width:720px;margin:40px auto;padding:0 20px;font-family:system-ui,sans-serif\">" +
            "<h1>" + Enc(product.Name) + "</h1>" +
            "<img src=\"" + Enc(image) + "\" alt=\"" + Enc(product.Name) + "\" style=\"max-width:320px;height:auto\">" +
            "<p><strong>$" + price + "</strong> · " + (product.Stock > 0 ? "In stock" : "Out of stock") + "</p>" +
            "<p>" + Enc(product.Description) + "</p>" +
            "<p><a href=\"/?product=" + Uri.EscapeDataString(product.Slug) + "\">Open the interactive page</a></p>" +
            "</main></noscript>");

    ctx.Response.Headers.CacheControl = "public, max-age=300";
    return Results.Content(html, "text/html; charset=utf-8");
});

api.MapGet("/products", async Task<IResult> (
    AppDbContext db, string? category, string? search, int page = 1, int pageSize = 9,
    string? sort = null, decimal? minPrice = null, decimal? maxPrice = null) =>
{
    page = page < 1 ? 1 : page;
    pageSize = pageSize < 1 ? 9 : Math.Min(pageSize, 60);

    var query = db.Products.AsNoTracking().Include(p => p.Category)
        .Where(p => p.IsActive);

    if (!string.IsNullOrWhiteSpace(category))
        query = query.Where(p => p.Category != null &&
            p.Category.Name.ToLower() == category.Trim().ToLower());
    if (minPrice.HasValue) query = query.Where(p => p.Price >= minPrice.Value);
    if (maxPrice.HasValue) query = query.Where(p => p.Price <= maxPrice.Value);
    if (!string.IsNullOrWhiteSpace(search))
    {
        var term = search.Trim().ToLower();
        query = query.Where(p => p.Name.ToLower().Contains(term) ||
                                 p.Description.ToLower().Contains(term) ||
                                 (p.Category != null && p.Category.Name.ToLower().Contains(term)));
    }

    query = sort switch
    {
        "price-asc" => query.OrderBy(p => p.Price),
        "price-desc" => query.OrderByDescending(p => p.Price),
        "rating" => query.OrderByDescending(p => p.Rating),
        "newest" => query.OrderByDescending(p => p.CreatedAt),
        _ => query.OrderBy(p => p.Id)
    };

    var total = await query.CountAsync();
    var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
        .ToListAsync();
    return Results.Ok(new PagedProducts(
        items.Select(ToDto).ToList(), page, pageSize, total,
        Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))));
});

api.MapGet("/products/featured", async Task<IResult> (AppDbContext db, int limit = 6) =>
{
    limit = limit < 1 ? 6 : Math.Min(limit, 24);
    var items = await db.Products.AsNoTracking().Include(p => p.Category)
        .Where(p => p.IsActive && p.Featured).OrderBy(p => p.Id).Take(limit).ToListAsync();
    if (items.Count == 0)
        items = await db.Products.AsNoTracking().Include(p => p.Category)
            .Where(p => p.IsActive).OrderByDescending(p => p.Rating).Take(limit).ToListAsync();
    return Results.Ok(items.Select(ToDto).ToList());
});

api.MapGet("/products/suggest", async Task<IResult> (AppDbContext db, string? q, int limit = 6) =>
{
    var term = Clean(q)?.ToLowerInvariant();
    if (term is null || term.Length < 2)
        return Results.Ok(Array.Empty<ProductSuggestionDto>());
    limit = Math.Clamp(limit, 1, 10);
    var items = await db.Products.AsNoTracking().Include(p => p.Category)
        .Where(p => p.IsActive && (p.Name.ToLower().Contains(term) ||
                                   p.Description.ToLower().Contains(term)))
        .OrderByDescending(p => p.Rating).ThenBy(p => p.Name)
        .Take(limit)
        .Select(p => new ProductSuggestionDto(
            p.Id, p.Name, p.Slug, p.Image, p.Price, p.Category!.Name))
        .ToListAsync();
    return Results.Ok(items);
});

api.MapGet("/products/{id:int}", async Task<IResult> (AppDbContext db, int id) =>
{
    var p = await db.Products.AsNoTracking().Include(x => x.Category)
        .FirstOrDefaultAsync(x => x.Id == id && x.IsActive);
    return p is null ? Err("Producto no encontrado.", 404) : Results.Ok(ToDto(p));
});

api.MapGet("/products/{id:int}/related", async Task<IResult> (AppDbContext db, int id, int limit = 4) =>
{
    limit = limit < 1 ? 4 : Math.Min(limit, 12);
    var product = await db.Products.AsNoTracking()
        .FirstOrDefaultAsync(p => p.Id == id && p.IsActive);
    if (product is null) return Err("Producto no encontrado.", 404);

    var items = await db.Products.AsNoTracking().Include(p => p.Category)
        .Where(p => p.IsActive && p.Id != id && p.CategoryId == product.CategoryId)
        .OrderByDescending(p => p.Rating).ThenBy(p => p.Id)
        .Take(limit).ToListAsync();
    if (items.Count < limit)
    {
        var exclude = items.Select(p => p.Id).Append(id).ToHashSet();
        var fallback = await db.Products.AsNoTracking().Include(p => p.Category)
            .Where(p => p.IsActive && !exclude.Contains(p.Id))
            .OrderByDescending(p => p.Rating).ThenBy(p => p.Id)
            .Take(limit - items.Count).ToListAsync();
        items.AddRange(fallback);
    }
    return Results.Ok(items.Select(ToDto).ToList());
});

api.MapPost("/products/{id:int}/notify", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, StockNotifyRequest body) =>
{
    var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id && p.IsActive);
    if (product is null) return Err("Producto no encontrado.", 404);
    var me = await auth.ResolveAsync(ctx);
    var email = Clean(body.Email)?.ToLowerInvariant() ?? me?.Email;
    if (!IsEmail(email)) return Err("Introduce un email válido.");
    if (product.Stock > 0)
        return Results.Ok(new { message = "Este producto ya está disponible." });
    if (!await db.StockNotifications.AnyAsync(n => n.ProductId == id && n.Email == email))
    {
        db.StockNotifications.Add(new StockNotification
        {
            ProductId = id,
            Email = email!
        });
        await db.SaveChangesAsync();
    }
    return Results.Ok(new { message = "Te avisaremos por email cuando vuelva a estar disponible." });
}).RequireRateLimiting("auth");

api.MapGet("/products/slug/{slug}", async Task<IResult> (AppDbContext db, string slug) =>
{
    var clean = slug.Trim().ToLowerInvariant();
    var p = await db.Products.AsNoTracking().Include(x => x.Category)
        .FirstOrDefaultAsync(x => x.Slug == clean && x.IsActive);
    return p is null ? Err("Producto no encontrado.", 404) : Results.Ok(ToDto(p));
});

// ── Product reviews ────────────────────────────────────────────────────────
api.MapGet("/products/{id:int}/reviews", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id && p.IsActive);
    if (product is null) return Err("Producto no encontrado.", 404);
    var me = await auth.ResolveAsync(ctx);

    var approved = await db.Reviews.AsNoTracking()
        .Where(r => r.ProductId == id && r.IsApproved)
        .OrderByDescending(r => r.CreatedAt)
        .Take(60)
        .ToListAsync();
    var distribution = new int[5];
    foreach (var rating in await db.Reviews.AsNoTracking()
        .Where(r => r.ProductId == id && r.IsApproved)
        .Select(r => r.Rating)
        .ToListAsync())
    {
        distribution[Math.Clamp(rating, 1, 5) - 1]++;
    }

    var mine = me is null ? null : await db.Reviews.AsNoTracking()
        .FirstOrDefaultAsync(r => r.ProductId == id && r.UserId == me.Id);
    var summary = new ReviewSummary(
        product.Rating, product.ReviewCount, distribution.Sum(), distribution);
    return Results.Ok(new ProductReviewsDto(
        summary,
        approved.Select(r => ToReviewDto(r, me?.Id)).ToList(),
        mine is null ? null : ToReviewDto(mine, me!.Id)));
});

api.MapPost("/products/{id:int}/reviews", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, ReviewRequest body) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (me is null) return Err("Inicia sesión para escribir una reseña.", 401);
    var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id && p.IsActive);
    if (product is null) return Err("Producto no encontrado.", 404);
    if (body.Rating < 1 || body.Rating > 5)
        return Err("Elige una valoración de 1 a 5 estrellas.");
    var text = Clean(body.Body);
    if (text is null || text.Length < 10)
        return Err("Escribe al menos 10 caracteres en tu reseña.");
    if (text.Length > 2000) text = text[..2000];
    var title = Clean(body.Title);
    if (title is not null && title.Length > 160) title = title[..160];

    var review = await db.Reviews.FirstOrDefaultAsync(r => r.ProductId == id && r.UserId == me.Id);
    var isNew = review is null;
    var wasApproved = review is not null && review.IsApproved;
    if (review is null)
    {
        review = new Review { ProductId = id, UserId = me.Id };
        db.Reviews.Add(review);
    }
    review.AuthorName = me.Name;
    review.Rating = body.Rating;
    review.Title = title ?? "";
    review.Body = text;
    // Edited reviews go back through moderation; the old verdict no longer applies.
    review.IsApproved = false;
    review.ModeratedAt = null;
    review.CreatedAt = DateTime.UtcNow;
    await db.SaveChangesAsync();
    if (wasApproved)
    {
        // The review was published before the edit; take it out of the average.
        await RecalculateProductRatingAsync(db, id);
        await db.SaveChangesAsync();
    }
    return Results.Ok(new
    {
        message = isNew
            ? "Gracias. Tu reseña está pendiente de moderación."
            : "Reseña actualizada. Volverá a revisarse antes de publicarse.",
        pending = true
    });
}).RequireRateLimiting("auth");

api.MapDelete("/products/{id:int}/reviews/mine", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (me is null) return Err("No autorizado.", 401);
    var review = await db.Reviews.FirstOrDefaultAsync(r => r.ProductId == id && r.UserId == me.Id);
    if (review is null) return Err("No tienes una reseña para este producto.", 404);
    var wasApproved = review.IsApproved;
    db.Reviews.Remove(review);
    await db.SaveChangesAsync();
    if (wasApproved)
    {
        await RecalculateProductRatingAsync(db, id);
        await db.SaveChangesAsync();
    }
    return Results.Ok(new { deleted = true });
});

api.MapGet("/categories", async Task<IResult> (AppDbContext db) =>
{
    var cats = await db.Categories.AsNoTracking().Where(c => c.IsActive)
        .OrderBy(c => c.SortOrder).ToListAsync();
    var counts = await db.Products.AsNoTracking().Where(p => p.IsActive)
        .GroupBy(p => p.CategoryId)
        .Select(g => new { g.Key, Count = g.Count() })
        .ToDictionaryAsync(x => x.Key, x => x.Count);
    return Results.Ok(cats.Select(c => new CategoryDto(
        c.Id, c.Name, c.Icon, counts.GetValueOrDefault(c.Id), c.Image)).ToList());
});

api.MapGet("/site", async Task<IResult> (AppDbContext db) =>
    Results.Ok(ToSiteDto(await db.SiteSettings.AsNoTracking().FirstAsync(s => s.Id == 1))));

api.MapPost("/newsletter", async Task<IResult> (
    HttpContext ctx, AppDbContext db, EmailService mailer, NewsletterRequest body) =>
{
    var email = Clean(body.Email)?.ToLowerInvariant();
    if (!IsEmail(email)) return Err("Introduce un email válido.");
    if (await db.NewsletterSubscribers.AnyAsync(n => n.Email == email))
        return Results.Ok(new { message = "Ya estás suscrito." });
    var subscriber = new NewsletterSubscriber
    {
        Email = email!,
        Token = PasswordResetHelper.CreateToken()
    };
    db.NewsletterSubscribers.Add(subscriber);
    await db.SaveChangesAsync();
    var unsubscribe = PublicOrigin(ctx) + "/unsubscribe.html?token=" +
        Uri.EscapeDataString(subscriber.Token);
    var (subject, html) = EmailTemplates.NewsletterWelcome(email!, PublicOrigin(ctx), unsubscribe);
    await mailer.SendAsync(email!, subject, html);
    return Results.Ok(new { message = "¡Suscripción confirmada!" });
});

api.MapGet("/newsletter/unsubscribe", async Task<IResult> (AppDbContext db, string? token) =>
{
    var clean = Clean(token);
    if (clean is null || clean.Length < 20)
        return Err("Enlace no válido o caducado.");
    var subscriber = await db.NewsletterSubscribers
        .FirstOrDefaultAsync(n => n.Token == clean);
    if (subscriber is not null)
    {
        db.NewsletterSubscribers.Remove(subscriber);
        await db.SaveChangesAsync();
    }
    // Always answer the same way: a leaked link should not confirm subscriptions.
    return Results.Ok(new
    {
        message = "Si estabas suscrito, ya no recibirás más emails de Stuffsus."
    });
});

// ── Contact form ─────────────────────────────────────────────────────────────

api.MapPost("/contact", async Task<IResult> (
    HttpContext ctx, AppDbContext db, EmailService mailer, ContactRequest body) =>
{
    // Honeypot: real visitors never see this field.
    if (!string.IsNullOrWhiteSpace(body.Website))
        return Results.Ok(new { message = "Mensaje recibido. Te responderemos lo antes posible." });
    var name = Clean(body.Name);
    var email = Clean(body.Email)?.ToLowerInvariant();
    var subject = Clean(body.Subject);
    var message = Clean(body.Body);
    if (name is null || name.Length < 2) return Err("Indica tu nombre.");
    if (!IsEmail(email)) return Err("Introduce un email válido.");
    if (subject is null || subject.Length < 3) return Err("Indica un asunto.");
    if (message is null || message.Length < 10) return Err("Cuéntanos un poco más (mínimo 10 caracteres).");
    if (message.Length > 4000) return Err("El mensaje es demasiado largo (máximo 4000 caracteres).");
    var contact = new ContactMessage
    {
        Name = name,
        Email = email!,
        Subject = subject,
        Body = message
    };
    db.ContactMessages.Add(contact);
    await db.SaveChangesAsync();
    try
    {
        var site = await db.SiteSettings.FirstAsync(s => s.Id == 1);
        var to = IsEmail(site.ContactEmail) ? site.ContactEmail
            : await db.Users.Where(u => u.Role == "Admin").Select(u => u.Email).FirstOrDefaultAsync();
        if (IsEmail(to))
        {
            var (mailSubject, html) = EmailTemplates.ContactNotification(contact);
            await mailer.SendAsync(to!, mailSubject, html);
        }
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo notificar el mensaje de contacto {Id}.", contact.Id);
    }
    return Results.Ok(new { message = "Mensaje recibido. Te responderemos lo antes posible." });
}).RequireRateLimiting("auth");

// ── Authentication ───────────────────────────────────────────────────────────

api.MapPost("/auth/register", async Task<IResult> (
    HttpContext ctx, AppDbContext db, AuthService auth, EmailService mailer, RegisterRequest body) =>
{
    var name = Clean(body.Name);
    var email = Clean(body.Email)?.ToLowerInvariant();
    var password = body.Password ?? "";
    if (name is null || name.Length < 2) return Err("Introduce tu nombre.");
    if (!IsEmail(email)) return Err("Introduce un email válido.");
    if (PasswordPolicy.IsWeak(password))
        return Err("La contraseña debe tener al menos 8 caracteres y no ser demasiado común.");
    if (await db.Users.AnyAsync(u => u.Email == email)) return Err("Ese email ya está registrado.", 409);

    var user = new User { Name = name, Email = email!, PasswordHash = PasswordHelper.Hash(password) };
    var verifyToken = IssueVerificationToken(user);
    db.Users.Add(user);
    await db.SaveChangesAsync();
    var token = auth.CreateSession(user);
    await db.SaveChangesAsync();
    var origin = PublicOrigin(ctx);
    var verifyUrl = origin + "/verify.html?token=" + Uri.EscapeDataString(verifyToken);
    var (subject, html) = EmailTemplates.Welcome(user.Name, origin, verifyUrl);
    await mailer.SendAsync(user.Email, subject, html);
    return Results.Ok(new AuthResult(token, ToUserDto(user)));
}).RequireRateLimiting("auth");

api.MapPost("/auth/verify-email", async Task<IResult> (AppDbContext db, VerifyEmailRequest body) =>
{
    var token = Clean(body.Token);
    if (token is null || token.Length < 20) return Err("Enlace no válido o caducado.");
    var hash = PasswordResetHelper.HashToken(token);
    var user = await db.Users.FirstOrDefaultAsync(u => u.VerifyTokenHash == hash);
    if (user is null || user.VerifyTokenExpiresAt is null || user.VerifyTokenExpiresAt < DateTime.UtcNow)
        return Err("El enlace no es válido o ha caducado.", 400);
    user.EmailVerified = true;
    user.VerifyTokenHash = "";
    user.VerifyTokenExpiresAt = null;
    await db.SaveChangesAsync();
    return Results.Ok(new { verified = true, message = "Email verificado. ¡Gracias!" });
}).RequireRateLimiting("auth");

api.MapPost("/auth/verify-email/resend", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (me is null) return Err("No autorizado.", 401);
    if (me.EmailVerified)
        return Results.Ok(new { message = "Tu email ya está verificado." });
    var token = IssueVerificationToken(me);
    await db.SaveChangesAsync();
    var verifyUrl = PublicOrigin(ctx) + "/verify.html?token=" + Uri.EscapeDataString(token);
    var (subject, html) = EmailTemplates.VerifyEmail(me.Name, verifyUrl);
    await mailer.SendAsync(me.Email, subject, html);
    return Results.Ok(new { message = "Te hemos enviado un nuevo enlace de verificación." });
}).RequireRateLimiting("auth");

api.MapPost("/auth/login", async Task<IResult> (
    AppDbContext db, AuthService auth, IMemoryCache cache, LoginRequest body) =>
{
    var email = Clean(body.Email)?.ToLowerInvariant();
    var password = body.Password ?? "";
    if (email is null || password.Length == 0) return Err("Introduce email y contraseña.");

    var throttleKey = "login-fail:" + email;
    cache.TryGetValue(throttleKey, out int failures);
    if (failures >= 5)
        return Err("Demasiados intentos fallidos. Espera 15 minutos o restablece tu contraseña.", 429);

    var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
    if (user is null || !PasswordHelper.Verify(password, user.PasswordHash))
    {
        cache.Set(throttleKey, failures + 1, TimeSpan.FromMinutes(15));
        return Err("Email o contraseña incorrectos.", 401);
    }
    if (!user.IsActive) return Err("Esta cuenta está desactivada.", 403);
    cache.Remove(throttleKey);
    var token = auth.CreateSession(user);
    await db.SaveChangesAsync();
    return Results.Ok(new AuthResult(token, ToUserDto(user)));
}).RequireRateLimiting("auth");

api.MapPost("/auth/guest", async Task<IResult> (AppDbContext db, AuthService auth) =>
{
    var unique = Guid.NewGuid().ToString("N")[..10];
    var user = new User
    {
        Name = "Guest",
        Email = $"guest-{unique}@stuffsus.local",
        PasswordHash = PasswordHelper.Hash(Guid.NewGuid().ToString("N")),
        Role = "Customer"
    };
    db.Users.Add(user);
    await db.SaveChangesAsync();
    var token = auth.CreateSession(user);
    await db.SaveChangesAsync();
    return Results.Ok(new AuthResult(token, ToUserDto(user)));
}).RequireRateLimiting("auth");

api.MapPost("/auth/forgot-password", async Task<IResult> (
    HttpContext ctx, AppDbContext db, EmailService email, ForgotPasswordRequest body) =>
{
    var address = Clean(body.Email)?.ToLowerInvariant();
    // Always answer the same way so the endpoint cannot be used to enumerate accounts.
    var generic = Results.Ok(new
    {
        message = "Si el email está registrado, recibirás un enlace para restablecer la contraseña."
    });
    if (!IsEmail(address)) return generic;

    var user = await db.Users.FirstOrDefaultAsync(u => u.Email == address);
    if (user is null || !user.IsActive) return generic;

    var previous = await db.PasswordResetTokens
        .Where(t => t.UserId == user.Id && t.UsedAt == null).ToListAsync();
    db.PasswordResetTokens.RemoveRange(previous);

    var token = PasswordResetHelper.CreateToken();
    db.PasswordResetTokens.Add(new PasswordResetToken
    {
        UserId = user.Id,
        TokenHash = PasswordResetHelper.HashToken(token),
        ExpiresAt = DateTime.UtcNow.AddMinutes(60)
    });
    await db.SaveChangesAsync();

    var url = PublicOrigin(ctx) + "/login.html?reset=" + Uri.EscapeDataString(token);
    var (subject, html) = EmailTemplates.PasswordReset(user.Name, url);
    await email.SendAsync(user.Email, subject, html);
    return generic;
}).RequireRateLimiting("auth");

api.MapPost("/auth/reset-password", async Task<IResult> (
    AppDbContext db, ResetPasswordRequest body) =>
{
    var token = Clean(body.Token);
    var password = body.Password ?? "";
    if (token is null || token.Length < 20) return Err("Enlace no válido o caducado.");
    if (PasswordPolicy.IsWeak(password))
        return Err("La contraseña debe tener al menos 8 caracteres y no ser demasiado común.");

    var hash = PasswordResetHelper.HashToken(token);
    var reset = await db.PasswordResetTokens.FirstOrDefaultAsync(t => t.TokenHash == hash);
    if (reset is null || reset.UsedAt is not null || reset.ExpiresAt < DateTime.UtcNow)
        return Err("Enlace no válido o caducado.");
    var user = await db.Users.FindAsync(reset.UserId);
    if (user is null || !user.IsActive) return Err("Enlace no válido o caducado.");

    user.PasswordHash = PasswordHelper.Hash(password);
    reset.UsedAt = DateTime.UtcNow;
    // A password change closes every open session and any other pending link.
    var sessions = await db.Sessions.Where(s => s.UserId == user.Id).ToListAsync();
    db.Sessions.RemoveRange(sessions);
    var otherResets = await db.PasswordResetTokens
        .Where(t => t.UserId == user.Id && t.Id != reset.Id && t.UsedAt == null).ToListAsync();
    db.PasswordResetTokens.RemoveRange(otherResets);
    await db.SaveChangesAsync();
    return Results.Ok(new { message = "Contraseña actualizada. Inicia sesión de nuevo." });
}).RequireRateLimiting("auth");

api.MapGet("/auth/me", async Task<IResult> (HttpContext ctx, AuthService auth) =>
{
    var user = await auth.ResolveAsync(ctx);
    return user is null ? Err("Sesión no válida.", 401) : Results.Ok(ToUserDto(user));
});

api.MapPut("/auth/me", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, ProfileRequest body) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var name = Clean(body.Name);
    var email = Clean(body.Email)?.ToLowerInvariant();
    if (name is not null && name.Length < 2) return Err("El nombre debe tener al menos 2 caracteres.");
    if (email is not null)
    {
        if (!IsEmail(email)) return Err("Introduce un email válido.");
        if (await db.Users.AnyAsync(u => u.Email == email && u.Id != user.Id))
            return Err("Ese email ya está en uso.", 409);
    }
    if (name is not null) user.Name = name;
    if (email is not null && !string.Equals(user.Email, email, StringComparison.Ordinal))
    {
        user.Email = email;
        user.EmailVerified = false;
        user.VerifyTokenHash = "";
        user.VerifyTokenExpiresAt = null;
    }
    await db.SaveChangesAsync();
    return Results.Ok(ToUserDto(user));
});

api.MapPost("/auth/change-password", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, ChangePasswordRequest body) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    if (string.IsNullOrEmpty(body.CurrentPassword) ||
        !PasswordHelper.Verify(body.CurrentPassword, user.PasswordHash))
        return Err("La contraseña actual no es correcta.");
    var next = body.NewPassword ?? "";
    if (PasswordPolicy.IsWeak(next))
        return Err("La nueva contraseña debe tener al menos 8 caracteres y no ser demasiado común.");
    if (next == body.CurrentPassword) return Err("La nueva contraseña debe ser diferente.");
    user.PasswordHash = PasswordHelper.Hash(next);
    // Keep the current session alive, close every other one.
    var current = AuthService.RawToken(ctx);
    if (!string.IsNullOrEmpty(current))
    {
        var currentHash = AuthService.HashToken(current);
        var others = await db.Sessions
            .Where(s => s.UserId == user.Id && s.Token != currentHash).ToListAsync();
        db.Sessions.RemoveRange(others);
    }
    Audit(db, user, "password", "account", user.Id, "Contraseña actualizada");
    await db.SaveChangesAsync();
    return Results.Ok(new { updated = true });
});

api.MapGet("/account/export", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var addresses = await db.Addresses.Where(a => a.UserId == user.Id)
        .OrderByDescending(a => a.IsDefault).ThenByDescending(a => a.Id).ToListAsync();
    var orders = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .Where(o => o.CartKey == "user:" + user.Id)
        .OrderByDescending(o => o.Id).ToListAsync();
    return Results.Ok(new
    {
        exportedAt = DateTime.UtcNow,
        account = ToUserDto(user),
        addresses = addresses.Select(ToAddressDto).ToList(),
        orders = orders.Select(o => ToOrderDto(o) with { AdminNote = "" }).ToList()
    });
});

api.MapDelete("/auth/me", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, [FromBody] DeleteAccountRequest body) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    if (string.IsNullOrEmpty(body.Password) ||
        !PasswordHelper.Verify(body.Password, user.PasswordHash))
        return Err("La contraseña no es correcta.");
    if (AuthService.IsAdmin(user))
        return Err("Las cuentas de administrador no se pueden borrar desde la tienda.");
    var sessions = await db.Sessions.Where(s => s.UserId == user.Id).ToListAsync();
    db.Sessions.RemoveRange(sessions);
    var resets = await db.PasswordResetTokens.Where(t => t.UserId == user.Id).ToListAsync();
    db.PasswordResetTokens.RemoveRange(resets);
    var addresses = await db.Addresses.Where(a => a.UserId == user.Id).ToListAsync();
    db.Addresses.RemoveRange(addresses);
    // Orders stay for accounting, but the account itself disappears.
    Audit(db, null, "delete", "account", user.Id, user.Email);
    db.Users.Remove(user);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = true });
});

// ── Saved addresses ─────────────────────────────────────────────────────────

api.MapGet("/addresses", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var items = await db.Addresses.Where(a => a.UserId == user.Id)
        .OrderByDescending(a => a.IsDefault).ThenByDescending(a => a.Id).ToListAsync();
    return Results.Ok(items.Select(ToAddressDto).ToList());
});

api.MapPost("/addresses", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, AddressRequest body) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var recipient = Clean(body.Recipient);
    var line1 = Clean(body.Line1);
    var city = Clean(body.City);
    if (recipient is null || line1 is null || city is null)
        return Err("Completa destinatario, dirección y ciudad.");
    var existing = await db.Addresses.Where(a => a.UserId == user.Id).ToListAsync();
    if (existing.Count >= 10) return Err("Puedes guardar hasta 10 direcciones.");
    var address = new Address
    {
        UserId = user.Id,
        Label = Clean(body.Label) ?? "Home",
        Recipient = recipient,
        Phone = Clean(body.Phone) ?? "",
        Line1 = line1,
        City = city,
        Zip = Clean(body.Zip) ?? "",
        Country = Clean(body.Country) ?? "",
        IsDefault = body.IsDefault || existing.Count == 0
    };
    if (address.IsDefault)
        foreach (var other in existing) other.IsDefault = false;
    db.Addresses.Add(address);
    await db.SaveChangesAsync();
    return Results.Ok(ToAddressDto(address));
});

api.MapPut("/addresses/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, AddressRequest body) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var address = await db.Addresses.FirstOrDefaultAsync(a => a.Id == id && a.UserId == user.Id);
    if (address is null) return Err("Dirección no encontrada.", 404);
    var recipient = Clean(body.Recipient);
    var line1 = Clean(body.Line1);
    var city = Clean(body.City);
    if (recipient is null || line1 is null || city is null)
        return Err("Completa destinatario, dirección y ciudad.");
    address.Label = Clean(body.Label) ?? address.Label;
    address.Recipient = recipient;
    address.Phone = Clean(body.Phone) ?? "";
    address.Line1 = line1;
    address.City = city;
    address.Zip = Clean(body.Zip) ?? "";
    address.Country = Clean(body.Country) ?? "";
    if (body.IsDefault)
    {
        var others = await db.Addresses.Where(a => a.UserId == user.Id && a.Id != id).ToListAsync();
        foreach (var other in others) other.IsDefault = false;
        address.IsDefault = true;
    }
    await db.SaveChangesAsync();
    return Results.Ok(ToAddressDto(address));
});

api.MapDelete("/addresses/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var address = await db.Addresses.FirstOrDefaultAsync(a => a.Id == id && a.UserId == user.Id);
    if (address is null) return Err("Dirección no encontrada.", 404);
    var wasDefault = address.IsDefault;
    db.Addresses.Remove(address);
    await db.SaveChangesAsync();
    if (wasDefault)
    {
        var next = await db.Addresses.Where(a => a.UserId == user.Id)
            .OrderByDescending(a => a.Id).FirstOrDefaultAsync();
        if (next is not null)
        {
            next.IsDefault = true;
            await db.SaveChangesAsync();
        }
    }
    return Results.Ok(new { deleted = id });
});

api.MapPost("/addresses/{id:int}/default", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Sesión no válida.", 401);
    var address = await db.Addresses.FirstOrDefaultAsync(a => a.Id == id && a.UserId == user.Id);
    if (address is null) return Err("Dirección no encontrada.", 404);
    var others = await db.Addresses.Where(a => a.UserId == user.Id && a.Id != id).ToListAsync();
    foreach (var other in others) other.IsDefault = false;
    address.IsDefault = true;
    await db.SaveChangesAsync();
    return Results.Ok(ToAddressDto(address));
});

// ── Cart & checkout ──────────────────────────────────────────────────────────

api.MapGet("/cart", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
    Results.Ok(ToCartDto(await GetOrCreateCart(db, await CartKeyOf(ctx, auth)))));

api.MapPost("/cart/items", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, CartRequest body) =>
{
    var product = await db.Products.FirstOrDefaultAsync(p => p.Id == body.ProductId && p.IsActive);
    if (product is null) return Err("Producto no encontrado.", 404);
    var qty = Math.Clamp(body.Quantity, 1, 99);
    if (product.Stock < 1) return Err("Producto sin stock.");
    qty = Math.Min(qty, product.Stock);
    var cart = await GetOrCreateCart(db, await CartKeyOf(ctx, auth));
    var item = cart.Items.FirstOrDefault(i => i.ProductId == product.Id);
    if (item is null)
        cart.Items.Add(new CartItem { ProductId = product.Id, Quantity = qty });
    else
        item.Quantity = Math.Min(99, item.Quantity + qty);
    await db.SaveChangesAsync();
    return Results.Ok(ToCartDto(await GetOrCreateCart(db, cart.Key)));
});

api.MapPut("/cart/items/{productId:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int productId, CartRequest body) =>
{
    var cart = await GetOrCreateCart(db, await CartKeyOf(ctx, auth));
    var item = cart.Items.FirstOrDefault(i => i.ProductId == productId);
    if (item is null) return Err("El producto no está en el carrito.", 404);
    if (body.Quantity <= 0)
        db.CartItems.Remove(item);
    else
    {
        var product = await db.Products.FindAsync(productId);
        item.Quantity = Math.Clamp(body.Quantity, 1, Math.Min(99, product?.Stock ?? 99));
    }
    await db.SaveChangesAsync();
    return Results.Ok(ToCartDto(await GetOrCreateCart(db, cart.Key)));
});

api.MapDelete("/cart/items/{productId:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int productId) =>
{
    var cart = await GetOrCreateCart(db, await CartKeyOf(ctx, auth));
    var item = cart.Items.FirstOrDefault(i => i.ProductId == productId);
    if (item is not null) db.CartItems.Remove(item);
    await db.SaveChangesAsync();
    return Results.Ok(ToCartDto(await GetOrCreateCart(db, cart.Key)));
});

api.MapDelete("/cart", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var cart = await GetOrCreateCart(db, await CartKeyOf(ctx, auth));
    db.CartItems.RemoveRange(cart.Items);
    await db.SaveChangesAsync();
    return Results.Ok(ToCartDto(cart));
});

api.MapPost("/checkout", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, CheckoutRequest body) =>
{
    var key = await CartKeyOf(ctx, auth);
    var cart = await GetOrCreateCart(db, key);
    if (cart.Items.Count == 0) return Err("Tu carrito está vacío.");

    var user = await auth.ResolveAsync(ctx);
    var name = Clean(body.CustomerName) ?? user?.Name;
    var email = Clean(body.Email)?.ToLowerInvariant() ?? user?.Email;
    var address = Clean(body.Address);
    if (name is null || !IsEmail(email) || address is null)
        return Err("Completa nombre, email y dirección de entrega.");

    var productIds = cart.Items.Select(i => i.ProductId).Distinct().ToList();
    var products = await db.Products.AsNoTracking()
        .Where(p => productIds.Contains(p.Id))
        .ToDictionaryAsync(p => p.Id);
    foreach (var item in cart.Items)
    {
        if (!products.TryGetValue(item.ProductId, out var product) || !product.IsActive)
            return Err("Un producto ya no está disponible.", 409);
        if (product.Stock < item.Quantity)
            return Err($"Stock insuficiente para {product.Name}. Quedan {product.Stock}.");
    }

    await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

    // Conditional updates make the decrement atomic even with concurrent checkouts.
    foreach (var item in cart.Items)
    {
        var updated = await db.Database.ExecuteSqlAsync($"""
            UPDATE "Products" SET "Stock" = "Stock" - {item.Quantity}
            WHERE "Id" = {item.ProductId} AND "IsActive" = 1 AND "Stock" >= {item.Quantity}
            """);
        if (updated == 0)
        {
            await tx.RollbackAsync();
            var productName = products.TryGetValue(item.ProductId, out var p) ? p.Name : "un producto";
            return Err($"Stock insuficiente para {productName}. Actualiza el carrito.", 409);
        }
    }

    var order = new Order
    {
        Number = await NextOrderNumber(db),
        CustomerName = name,
        Email = email!,
        Address = address,
        City = Clean(body.City) ?? "",
        Zip = Clean(body.Zip) ?? "",
        Phone = Clean(body.Phone) ?? "",
        Country = Clean(body.Country) ?? "",
        CustomerNote = Clean(body.Note) ?? "",
        PaymentMethod = Clean(body.PaymentMethod) ?? "Card",
        Status = "Pending",
        CartKey = key
    };
    AddOrderEvent(order, "Pending", "Pedido creado", "system");
    decimal subtotal = 0;
    foreach (var item in cart.Items)
    {
        var product = products[item.ProductId];
        order.Items.Add(new OrderItem
        {
            ProductId = product.Id,
            ProductName = product.Name,
            Image = product.Image,
            UnitPrice = product.Price,
            Quantity = item.Quantity
        });
        subtotal += product.Price * item.Quantity;
    }
    var quote = await CalculateQuote(db, subtotal, Clean(body.CouponCode));
    if (Clean(body.CouponCode) is { Length: > 0 } && quote.CouponCode is null)
    {
        await tx.RollbackAsync();
        return Err(quote.CouponError ?? "El cupón ya no está disponible.", 409);
    }
    order.Subtotal = subtotal;
    order.Discount = quote.Discount;
    order.Shipping = quote.Shipping;
    order.Tax = quote.Tax;
    order.Total = quote.Total;
    order.CouponCode = quote.CouponCode ?? "";
    if (quote.CouponCode is { Length: > 0 })
    {
        var used = await db.Coupons.FirstOrDefaultAsync(c => c.Code == quote.CouponCode);
        if (used is not null)
        {
            var updated = await db.Database.ExecuteSqlAsync($"""
                UPDATE "Coupons" SET "UsedCount" = "UsedCount" + 1
                WHERE "Id" = {used.Id} AND ("MaxUses" = 0 OR "UsedCount" < "MaxUses")
                """);
            if (updated == 0)
            {
                await tx.RollbackAsync();
                return Err("El cupón ya no está disponible.", 409);
            }
        }
    }
    db.Orders.Add(order);
    db.CartItems.RemoveRange(cart.Items);
    await db.SaveChangesAsync();
    await tx.CommitAsync();

    try
    {
        var (subject, html) = EmailTemplates.OrderConfirmation(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo preparar el email del pedido {Number}.", order.Number);
    }

    return Results.Ok(ToOrderDto(order));
}).RequireRateLimiting("checkout");

api.MapGet("/orders", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var key = await CartKeyOf(ctx, auth);
    var orders = await db.Orders.AsNoTracking().Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .Where(o => o.CartKey == key).OrderByDescending(o => o.Id).ToListAsync();
    return Results.Ok(orders.Select(o => ToOrderDto(o) with { AdminNote = "" }).ToList());
});

api.MapPost("/orders/{id:int}/cancel", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, int id) =>
{
    var key = await CartKeyOf(ctx, auth);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null || order.CartKey != key) return Err("Pedido no encontrado.", 404);
    if (!order.Status.Equals("Pending", StringComparison.OrdinalIgnoreCase) &&
        !order.Status.Equals("Paid", StringComparison.OrdinalIgnoreCase))
        return Err("Este pedido ya no se puede cancelar. Contacta con soporte.", 409);

    var before = order.Status;
    await ApplyOrderStatusAsync(db, order, "Cancelled");
    var me = await auth.ResolveAsync(ctx);
    AddOrderEvent(order, "Cancelled", "Cancelado por el cliente", me?.Email ?? "guest");
    Audit(db, me, "cancel", "order", order.Id,
        order.Number + ": " + before + " → Cancelled (cliente)");
    await db.SaveChangesAsync();
    foreach (var item in order.Items)
    {
        var product = await db.Products.FindAsync(item.ProductId);
        if (product is not null)
            await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
    }
    try
    {
        var (subject, html) = EmailTemplates.OrderCancelled(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo enviar el email de cancelación {Number}.", order.Number);
    }
    return Results.Ok(ToOrderDto(order) with { AdminNote = "" });
});

// ── Order reorder & invoice ─────────────────────────────────────────────────

api.MapPost("/orders/{id:int}/reorder", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var key = await CartKeyOf(ctx, auth);
    var order = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null || order.CartKey != key) return Err("Pedido no encontrado.", 404);
    if (order.Items.Count == 0) return Err("Este pedido no tiene productos que añadir.");

    var cart = await GetOrCreateCart(db, key);
    var added = 0;
    var skipped = 0;
    foreach (var line in order.Items)
    {
        var product = await db.Products.FindAsync(line.ProductId);
        if (product is null || !product.IsActive || product.Stock < 1) { skipped++; continue; }
        var item = cart.Items.FirstOrDefault(i => i.ProductId == product.Id);
        var current = item?.Quantity ?? 0;
        var available = Math.Max(0, Math.Min(99, product.Stock) - current);
        var qty = Math.Min(line.Quantity, available);
        if (qty < 1) { skipped++; continue; }
        if (item is null)
            cart.Items.Add(new CartItem { ProductId = product.Id, Quantity = qty });
        else item.Quantity += qty;
        added += qty;
    }
    if (added > 0) await db.SaveChangesAsync();
    cart = await GetOrCreateCart(db, key);
    return Results.Ok(new { added, skipped, cart = ToCartDto(cart) });
});

api.MapGet("/orders/{id:int}/invoice", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var user = await auth.ResolveAsync(ctx);
    var order = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null) return Err("Pedido no encontrado.", 404);
    var key = AuthService.CartKey(user, ctx);
    if (order.CartKey != key && !AuthService.IsAdmin(user))
        return Err("Pedido no encontrado.", 404);
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Content(InvoiceTemplate.Html(order, PublicOrigin(ctx)), "text/html; charset=utf-8");
});

// ── Returns & refunds ──────────────────────────────────────────────────────

api.MapGet("/returns", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var key = await CartKeyOf(ctx, auth);
    var returns = await db.ReturnRequests.AsNoTracking()
        .Include(r => r.Order).Include(r => r.Items)
        .Where(r => r.Order != null && r.Order.CartKey == key)
        .OrderByDescending(r => r.Id).ToListAsync();
    return Results.Ok(returns.Select(r => ToReturnDto(r)).ToList());
});

api.MapPost("/orders/{id:int}/returns", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer,
    int id, CreateReturnRequest body) =>
{
    var key = await CartKeyOf(ctx, auth);
    var me = await auth.ResolveAsync(ctx);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events)
        .Include(o => o.Returns).ThenInclude(r => r.Items)
        .FirstOrDefaultAsync(o => o.Id == id);
    if (order is null || order.CartKey != key) return Err("Pedido no encontrado.", 404);
    return await CreateReturnAsync(db, mailer, order, body, me,
        me?.Email ?? order.Email, PublicOrigin(ctx), app.Logger);
});

api.MapPost("/returns/{id:int}/cancel", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var key = await CartKeyOf(ctx, auth);
    var me = await auth.ResolveAsync(ctx);
    var ret = await db.ReturnRequests.Include(r => r.Order).Include(r => r.Items)
        .FirstOrDefaultAsync(r => r.Id == id);
    if (ret?.Order is null || ret.Order.CartKey != key) return Err("Devolución no encontrada.", 404);
    if (ret.Status != "Requested")
        return Err("Esta devolución ya no se puede cancelar.", 409);
    ret.Status = "Cancelled";
    ret.UpdatedAt = DateTime.UtcNow;
    AddOrderEvent(ret.Order, "Return cancelled", "Devolución cancelada por el cliente",
        me?.Email ?? ret.Email);
    Audit(db, me, "return-cancel", "order", ret.OrderId, ret.Order.Number + ": devolución cancelada");
    await db.SaveChangesAsync();
    return Results.Ok(ToReturnDto(ret));
});

// Public lookup: the order number and the checkout email are both required.
api.MapPost("/orders/lookup", async Task<IResult> (AppDbContext db, OrderLookupRequest body) =>
{
    var number = Clean(body.Number)?.ToUpperInvariant();
    var email = Clean(body.Email)?.ToLowerInvariant();
    if (number is null || !IsEmail(email))
        return Err("Introduce el número de pedido y el email de compra.");
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events)
        .Include(o => o.Returns).ThenInclude(r => r.Items)
        .FirstOrDefaultAsync(o => o.Number == number && o.Email.ToLower() == email);
    if (order is null)
        return Err("No encontramos un pedido con esos datos. Revisa el número y el email.", 404);
    return Results.Ok(ToOrderDto(order) with { AdminNote = "" });
}).RequireRateLimiting("auth");

// Guests can also request a return with the same number + email pair used to track.
api.MapPost("/orders/lookup/returns", async Task<IResult> (
    HttpContext ctx, AppDbContext db, EmailService mailer, PublicReturnRequest body) =>
{
    var number = Clean(body.Number)?.ToUpperInvariant();
    var email = Clean(body.Email)?.ToLowerInvariant();
    if (number is null || !IsEmail(email))
        return Err("Introduce el número de pedido y el email de compra.");
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events)
        .Include(o => o.Returns).ThenInclude(r => r.Items)
        .FirstOrDefaultAsync(o => o.Number == number && o.Email.ToLower() == email);
    if (order is null)
        return Err("No encontramos un pedido con esos datos. Revisa el número y el email.", 404);
    var request = new CreateReturnRequest { Reason = body.Reason, Items = body.Items };
    return await CreateReturnAsync(db, mailer, order, request, null, email!,
        PublicOrigin(ctx), app.Logger);
}).RequireRateLimiting("auth");

// ── Wishlist & cart merge ───────────────────────────────────────────────────

api.MapGet("/wishlist", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var key = await CartKeyOf(ctx, auth);
    var items = await db.WishlistItems.Include(w => w.Product).ThenInclude(p => p!.Category)
        .Where(w => w.Key == key && w.Product != null && w.Product.IsActive)
        .OrderByDescending(w => w.CreatedAt)
        .Select(w => w.Product!)
        .ToListAsync();
    return Results.Ok(items.Select(ToDto).ToList());
});

api.MapPost("/wishlist/{productId:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int productId) =>
{
    var key = await CartKeyOf(ctx, auth);
    if (!await db.Products.AnyAsync(p => p.Id == productId && p.IsActive))
        return Err("Producto no encontrado.", 404);
    if (!await db.WishlistItems.AnyAsync(w => w.Key == key && w.ProductId == productId))
    {
        db.WishlistItems.Add(new WishlistItem { Key = key, ProductId = productId });
        await db.SaveChangesAsync();
    }
    return Results.Ok(new { added = true, productId });
});

api.MapDelete("/wishlist/{productId:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int productId) =>
{
    var key = await CartKeyOf(ctx, auth);
    var item = await db.WishlistItems.FirstOrDefaultAsync(w => w.Key == key && w.ProductId == productId);
    if (item is not null)
    {
        db.WishlistItems.Remove(item);
        await db.SaveChangesAsync();
    }
    return Results.Ok(new { removed = productId });
});

api.MapPost("/cart/merge", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var user = await auth.ResolveAsync(ctx);
    if (user is null) return Err("Inicia sesión para fusionar el carrito.", 401);
    var guestId = Clean(ctx.Request.Headers["X-Cart-Id"].FirstOrDefault());
    if (guestId is null) return Results.Ok(ToCartDto(await GetOrCreateCart(db, $"user:{user.Id}")));

    var guestKey = "guest:" + guestId;
    var userKey = $"user:{user.Id}";

    // Orders placed as a guest with this browser and the same email become
    // visible in the account history once the customer signs in.
    var claimable = await db.Orders
        .Where(o => o.CartKey == guestKey && o.Email == user.Email)
        .ToListAsync();
    if (claimable.Count > 0)
    {
        foreach (var order in claimable) order.CartKey = userKey;
        await db.SaveChangesAsync();
    }

    // Move wishlist entries over too.
    var guestWishlist = await db.WishlistItems.Where(w => w.Key == guestKey).ToListAsync();
    if (guestWishlist.Count > 0)
    {
        var existing = await db.WishlistItems.Where(w => w.Key == userKey)
            .Select(w => w.ProductId).ToListAsync();
        foreach (var item in guestWishlist)
        {
            if (existing.Contains(item.ProductId)) db.WishlistItems.Remove(item);
            else { item.Key = userKey; existing.Add(item.ProductId); }
        }
        await db.SaveChangesAsync();
    }

    var guestCart = await db.Carts.Include(c => c.Items)
        .FirstOrDefaultAsync(c => c.Key == guestKey);
    if (guestCart is null || guestCart.Items.Count == 0)
        return Results.Ok(ToCartDto(await GetOrCreateCart(db, userKey)));

    var userCart = await GetOrCreateCart(db, userKey);
    foreach (var guestItem in guestCart.Items)
    {
        var product = await db.Products.FindAsync(guestItem.ProductId);
        if (product is null || !product.IsActive || product.Stock <= 0) continue;
        var item = userCart.Items.FirstOrDefault(i => i.ProductId == guestItem.ProductId);
        var maxQty = Math.Min(99, product.Stock);
        if (item is null) userCart.Items.Add(new CartItem { ProductId = product.Id, Quantity = Math.Min(guestItem.Quantity, maxQty) });
        else item.Quantity = Math.Min(maxQty, item.Quantity + guestItem.Quantity);
    }
    db.Carts.Remove(guestCart);
    await db.SaveChangesAsync();
    return Results.Ok(ToCartDto(await GetOrCreateCart(db, userCart.Key)));
});

api.MapPost("/checkout/quote", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, CheckoutRequest body) =>
{
    var cart = await GetOrCreateCart(db, await CartKeyOf(ctx, auth));
    if (cart.Items.Count == 0) return Err("Tu carrito está vacío.");
    decimal subtotal = 0;
    foreach (var item in cart.Items)
    {
        var product = await db.Products.FindAsync(item.ProductId);
        if (product is null || !product.IsActive) return Err("Un producto ya no está disponible.", 409);
        subtotal += product.Price * item.Quantity;
    }
    return Results.Ok(await CalculateQuote(db, subtotal, Clean(body.CouponCode)));
}).RequireRateLimiting("checkout");

// ── Admin: dashboard ─────────────────────────────────────────────────────────

var admin = api.MapGroup("/admin");

admin.MapGet("/summary", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int days = 14) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    days = Math.Clamp(days, 7, 90);
    var products = await db.Products.CountAsync();
    var orders = await db.Orders.CountAsync();
    var users = await db.Users.CountAsync();
    var revenue = await db.Orders.Where(o => o.Status != "Cancelled")
        .SumAsync(o => o.Total);
    var pending = await db.Orders.CountAsync(o => o.Status == "Pending");
    var subscribers = await db.NewsletterSubscribers.CountAsync();
    var recent = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .OrderByDescending(o => o.Id).Take(5).ToListAsync();
    var lowStock = await db.Products.Where(p => p.Stock <= 10 && p.IsActive)
        .OrderBy(p => p.Stock).Take(5).ToListAsync();
    var lowStockCount = await db.Products.CountAsync(p => p.Stock <= 10 && p.IsActive);

    var since = DateTime.UtcNow.Date.AddDays(-(days - 1));
    var unreadMessages = await db.ContactMessages.CountAsync(m => !m.IsRead);
    var pendingAlerts = await db.StockNotifications.CountAsync(n => n.NotifiedAt == null);
    var pendingReviews = await db.Reviews.CountAsync(r => !r.IsApproved && r.ModeratedAt == null);
    var pendingReturns = await db.ReturnRequests.CountAsync(r => r.Status == "Requested");
    var returnsTotal = await db.ReturnRequests.CountAsync();
    var refundedAmount = await db.ReturnRequests.Where(r => r.Status == "Refunded")
        .SumAsync(r => (decimal?)r.RefundAmount) ?? 0m;
    var fulfilledOrders = await db.Orders.CountAsync(o => o.Status != "Cancelled");
    var avgOrderValue = fulfilledOrders == 0 ? 0m : Math.Round(revenue / fulfilledOrders, 2);
    var newUsers = await db.Users.CountAsync(u => u.CreatedAt >= since);
    var rangeOrders = await db.Orders
        .Where(o => o.CreatedAt >= since && o.Status != "Cancelled")
        .Select(o => new { o.Id, o.CreatedAt, o.Total, o.Status })
        .ToListAsync();
    var salesByDay = Enumerable.Range(0, days).Select(i =>
    {
        var date = since.AddDays(i);
        var dayOrders = rangeOrders.Where(o => o.CreatedAt.Date == date).ToList();
        return new
        {
            date = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            label = date.ToString("dd MMM", CultureInfo.InvariantCulture),
            revenue = dayOrders.Sum(o => o.Total),
            orders = dayOrders.Count
        };
    }).ToList();

    // Cancelled orders are excluded from revenue but still shown in the status chart.
    var cancelledInRange = await db.Orders.CountAsync(o => o.CreatedAt >= since && o.Status == "Cancelled");
    var ordersByStatus = new[] { "Pending", "Paid", "Shipped", "Delivered", "Cancelled" }
        .Select(s => new
        {
            status = s,
            count = s == "Cancelled" ? cancelledInRange : rangeOrders.Count(o => o.Status == s)
        })
        .ToList();

    var orderIds = rangeOrders.Select(o => o.Id).ToList();
    var topProducts = orderIds.Count == 0
        ? new List<object>()
        : (await db.OrderItems.Where(i => orderIds.Contains(i.OrderId)).ToListAsync())
            .GroupBy(i => i.ProductName)
            .Select(g => new
            {
                name = g.Key,
                quantity = g.Sum(i => i.Quantity),
                revenue = g.Sum(i => i.UnitPrice * i.Quantity)
            })
            .OrderByDescending(x => x.revenue).Take(5).Cast<object>().ToList();

    return Results.Ok(new
    {
        products, orders, users, revenue, pending, subscribers,
        unreadMessages, pendingAlerts, pendingReviews, avgOrderValue, newUsers,
        pendingReturns, returnsTotal, refundedAmount,
        days, lowStockCount, salesByDay, ordersByStatus, topProducts,
        recentOrders = recent.Select(ToOrderDto).ToList(),
        lowStock = lowStock.Select(ToDto).ToList()
    });
});

// ── Admin: products ──────────────────────────────────────────────────────────

admin.MapGet("/products", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db,
    string? search, int? category, string? status, string? stock,
    int page = 1, int pageSize = 25, bool paged = false) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.Products.Include(p => p.Category).AsQueryable();
    var term = Clean(search)?.ToLowerInvariant();
    if (term is not null)
        query = query.Where(p => p.Name.ToLower().Contains(term) ||
                                 p.Description.ToLower().Contains(term) ||
                                 (p.Category != null && p.Category.Name.ToLower().Contains(term)));
    if (category is > 0) query = query.Where(p => p.CategoryId == category.Value);
    if (status is not null)
    {
        if (status.Equals("active", StringComparison.OrdinalIgnoreCase)) query = query.Where(p => p.IsActive);
        else if (status.Equals("hidden", StringComparison.OrdinalIgnoreCase) ||
                 status.Equals("inactive", StringComparison.OrdinalIgnoreCase)) query = query.Where(p => !p.IsActive);
    }
    if (stock is not null)
    {
        if (stock.Equals("low", StringComparison.OrdinalIgnoreCase))
            query = query.Where(p => p.Stock > 0 && p.Stock <= 10);
        else if (stock.Equals("out", StringComparison.OrdinalIgnoreCase))
            query = query.Where(p => p.Stock <= 0);
        else if (stock.Equals("in", StringComparison.OrdinalIgnoreCase))
            query = query.Where(p => p.Stock > 0);
    }

    if (!paged)
    {
        var all = await query.OrderBy(p => p.Id).ToListAsync();
        return Results.Ok(all.Select(ToDto).ToList());
    }

    page = Math.Max(1, page);
    pageSize = Math.Clamp(pageSize, 5, 100);
    var total = await query.CountAsync();
    var items = await query.OrderBy(p => p.Id)
        .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
    var allCount = await db.Products.CountAsync();
    var activeCount = await db.Products.CountAsync(p => p.IsActive);
    var lowStockCount = await db.Products.CountAsync(p => p.IsActive && p.Stock > 0 && p.Stock <= 10);
    var outOfStockCount = await db.Products.CountAsync(p => p.Stock <= 0);
    return Results.Ok(new
    {
        items = items.Select(ToDto).ToList(),
        total, page, pageSize,
        pages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)pageSize),
        counts = new
        {
            all = allCount,
            active = activeCount,
            hidden = allCount - activeCount,
            lowStock = lowStockCount,
            outOfStock = outOfStockCount
        }
    });
});

admin.MapPost("/products", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, ProductRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var name = Clean(body.Name);
    if (name is null || body.Price <= 0) return Err("Nombre y precio son obligatorios.");
    if (!await db.Categories.AnyAsync(c => c.Id == body.CategoryId)) return Err("Categoría no válida.");
    var product = new Product
    {
        Name = name,
        Slug = await UniqueProductSlug(db, name),
        Description = Clean(body.Description) ?? "Producto de la tienda Stuffsus.",
        Price = body.Price,
        OldPrice = body.OldPrice,
        Image = Clean(body.Image) ?? "img/product1.png",
        CategoryId = body.CategoryId,
        Rating = Math.Clamp(body.Rating, 0, 5),
        ReviewCount = Math.Max(0, body.ReviewCount),
        BaseRating = Math.Clamp(body.Rating, 0, 5),
        BaseReviewCount = Math.Max(0, body.ReviewCount),
        Stock = Math.Max(0, body.Stock),
        IsActive = body.IsActive,
        Featured = body.Featured
    };
    db.Products.Add(product);
    await db.SaveChangesAsync();
    Audit(db, me, "create", "product", product.Id, product.Name + " · " + product.Price.ToString("0.00", CultureInfo.InvariantCulture));
    await db.SaveChangesAsync();
    return Results.Ok(ToDto(product));
});

admin.MapPut("/products/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, int id, ProductRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var product = await db.Products.Include(p => p.Category).FirstOrDefaultAsync(p => p.Id == id);
    if (product is null) return Err("Producto no encontrado.", 404);
    var name = Clean(body.Name);
    if (name is null || body.Price <= 0) return Err("Nombre y precio son obligatorios.");
    if (!await db.Categories.AnyAsync(c => c.Id == body.CategoryId)) return Err("Categoría no válida.");
    var before = product.Name + " · " + product.Price.ToString("0.00", CultureInfo.InvariantCulture) +
        " · stock " + product.Stock;
    if (!string.Equals(product.Name, name, StringComparison.Ordinal) ||
        string.IsNullOrWhiteSpace(product.Slug))
        product.Slug = await UniqueProductSlug(db, name, product.Id);
    product.Name = name;
    product.Description = Clean(body.Description) ?? product.Description;
    product.Price = body.Price;
    product.OldPrice = body.OldPrice;
    product.Image = Clean(body.Image) ?? product.Image;
    product.CategoryId = body.CategoryId;
    product.Rating = Math.Clamp(body.Rating, 0, 5);
    product.ReviewCount = Math.Max(0, body.ReviewCount);
    product.BaseRating = Math.Clamp(body.Rating, 0, 5);
    product.BaseReviewCount = Math.Max(0, body.ReviewCount);
    product.Stock = Math.Max(0, body.Stock);
    product.IsActive = body.IsActive;
    product.Featured = body.Featured;
    await db.SaveChangesAsync();
    await RecalculateProductRatingAsync(db, product.Id);
    await db.SaveChangesAsync();
    Audit(db, me, "update", "product", product.Id, "Antes: " + before + " · Ahora: " + product.Name +
        " · " + product.Price.ToString("0.00", CultureInfo.InvariantCulture) + " · stock " + product.Stock);
    await db.SaveChangesAsync();
    await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
    return Results.Ok(ToDto(product));
});

admin.MapDelete("/products/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var product = await db.Products.FindAsync(id);
    if (product is null) return Err("Producto no encontrado.", 404);
    db.Products.Remove(product);
    Audit(db, me, "delete", "product", id, product.Name);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/products/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un producto.");
    if (ids.Length > 200) return Err("Máximo 200 productos por operación.");

    var products = await db.Products.Where(p => ids.Contains(p.Id)).ToListAsync();
    if (products.Count == 0) return Err("No se encontraron los productos.", 404);

    foreach (var product in products)
    {
        if (product.Image.StartsWith("/uploads/"))
        {
            var file = Path.Combine(webRoot, "uploads", Path.GetFileName(product.Image));
            if (File.Exists(file)) File.Delete(file);
        }
    }
    Audit(db, me, "bulk-delete", "product", string.Join(",", products.Select(p => p.Id)),
        products.Count + " productos: " + string.Join(", ", products.Select(p => p.Name).Take(8)));
    db.Products.RemoveRange(products);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = products.Count, ids = products.Select(p => p.Id).ToList() });
});

// ── Admin: review moderation ───────────────────────────────────────────────
admin.MapGet("/reviews", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, string? status, string? search) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.Reviews.Include(r => r.Product).Include(r => r.User).AsQueryable();
    if (string.Equals(status, "pending", StringComparison.OrdinalIgnoreCase))
        query = query.Where(r => !r.IsApproved && r.ModeratedAt == null);
    else if (string.Equals(status, "approved", StringComparison.OrdinalIgnoreCase))
        query = query.Where(r => r.IsApproved);
    else if (string.Equals(status, "rejected", StringComparison.OrdinalIgnoreCase))
        query = query.Where(r => !r.IsApproved && r.ModeratedAt != null);
    if (!string.IsNullOrWhiteSpace(search))
    {
        var term = search.Trim().ToLower();
        query = query.Where(r => r.Body.ToLower().Contains(term) ||
                                 r.Title.ToLower().Contains(term) ||
                                 r.AuthorName.ToLower().Contains(term) ||
                                 (r.Product != null && r.Product.Name.ToLower().Contains(term)));
    }
    var reviews = await query.OrderByDescending(r => r.CreatedAt).Take(400).ToListAsync();
    return Results.Ok(reviews.Select(r => new AdminReviewDto(
        r.Id, r.ProductId, r.Product?.Name ?? "—", r.AuthorName, r.User?.Email,
        r.Rating, r.Title, r.Body, r.IsApproved, r.CreatedAt, r.ModeratedAt)).ToList());
});

admin.MapPatch("/reviews/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, ReviewModerationRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    if (body.IsApproved is null) return Err("Indica si la reseña se aprueba o se rechaza.");
    var review = await db.Reviews.FirstOrDefaultAsync(r => r.Id == id);
    if (review is null) return Err("Reseña no encontrada.", 404);
    review.IsApproved = body.IsApproved.Value;
    review.ModeratedAt = DateTime.UtcNow;
    Audit(db, me, body.IsApproved.Value ? "approve" : "reject", "review", review.Id,
        review.AuthorName + " · " + review.Rating + "★");
    await db.SaveChangesAsync();
    await RecalculateProductRatingAsync(db, review.ProductId);
    await db.SaveChangesAsync();
    return Results.Ok(new { id = review.Id, isApproved = review.IsApproved });
});

admin.MapDelete("/reviews/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var review = await db.Reviews.FirstOrDefaultAsync(r => r.Id == id);
    if (review is null) return Err("Reseña no encontrada.", 404);
    var productId = review.ProductId;
    db.Reviews.Remove(review);
    Audit(db, me, "delete", "review", id, review.AuthorName + " · " + review.Rating + "★");
    await db.SaveChangesAsync();
    await RecalculateProductRatingAsync(db, productId);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/reviews/bulk-moderate", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, ReviewBulkRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos una reseña.");
    if (ids.Length > 200) return Err("Máximo 200 reseñas por operación.");
    var reviews = await db.Reviews.Where(r => ids.Contains(r.Id)).ToListAsync();
    if (reviews.Count == 0) return Err("No se encontraron las reseñas.", 404);
    foreach (var review in reviews)
    {
        review.IsApproved = body.IsApproved;
        review.ModeratedAt = DateTime.UtcNow;
    }
    Audit(db, me, body.IsApproved ? "bulk-approve" : "bulk-reject", "review",
        string.Join(",", reviews.Select(r => r.Id)),
        reviews.Count + " reseñas → " + (body.IsApproved ? "aprobadas" : "rechazadas"));
    await db.SaveChangesAsync();
    foreach (var productId in reviews.Select(r => r.ProductId).Distinct())
        await RecalculateProductRatingAsync(db, productId);
    await db.SaveChangesAsync();
    return Results.Ok(new { updated = reviews.Count, isApproved = body.IsApproved });
});

admin.MapPost("/reviews/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos una reseña.");
    if (ids.Length > 200) return Err("Máximo 200 reseñas por operación.");
    var reviews = await db.Reviews.Where(r => ids.Contains(r.Id)).ToListAsync();
    if (reviews.Count == 0) return Err("No se encontraron las reseñas.", 404);
    var productIds = reviews.Select(r => r.ProductId).Distinct().ToList();
    db.Reviews.RemoveRange(reviews);
    Audit(db, me, "bulk-delete", "review", string.Join(",", reviews.Select(r => r.Id)),
        reviews.Count + " reseñas eliminadas");
    await db.SaveChangesAsync();
    foreach (var productId in productIds)
        await RecalculateProductRatingAsync(db, productId);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = reviews.Count });
});

// ── Admin: image uploads ────────────────────────────────────────────────────

admin.MapPost("/upload", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, IFormFile file) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    if (file is null || file.Length == 0) return Err("Selecciona una imagen.");
    if (file.Length > 5 * 1024 * 1024) return Err("La imagen no puede superar los 5 MB.");

    var header = new byte[12];
    int read;
    await using (var probe = file.OpenReadStream())
        read = await probe.ReadAsync(header.AsMemory(0, header.Length));
    var ext = SniffImageExtension(read == header.Length ? header : header[..read]);
    if (ext is null)
        return Err("El archivo no es una imagen válida. Usa PNG, JPG, WEBP o GIF.");

    var fileName = Guid.NewGuid().ToString("N") + ext;
    var uploadsDir = Path.Combine(webRoot, "uploads");
    Directory.CreateDirectory(uploadsDir);
    var path = Path.Combine(uploadsDir, fileName);
    await using (var stream = File.Create(path))
    await using (var source = file.OpenReadStream())
    {
        await source.CopyToAsync(stream);
    }
    Audit(db, me, "upload", "file", fileName,
        "Imagen subida (" + Math.Round(file.Length / 1024d) + " KB)");
    await db.SaveChangesAsync();
    return Results.Ok(new { url = "/uploads/" + fileName, fileName = fileName });
}).RequireRateLimiting("upload");

admin.MapDelete("/upload/{fileName}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, string fileName) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    if (fileName.Contains('/') || fileName.Contains('\\') || fileName.Contains(".."))
        return Err("Nombre de archivo no válido.");
    var path = Path.Combine(webRoot, "uploads", fileName);
    if (File.Exists(path)) File.Delete(path);
    Audit(db, me, "delete", "file", fileName, "Imagen eliminada");
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = fileName });
});

admin.MapPatch("/products/{id:int}/stock", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, int id, StockRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var product = await db.Products.Include(p => p.Category).FirstOrDefaultAsync(p => p.Id == id);
    if (product is null) return Err("Producto no encontrado.", 404);
    var before = product.Stock;
    product.Stock = Math.Max(0, body.Stock);
    Audit(db, me, "stock", "product", id, product.Name + ": " + before + " → " + product.Stock);
    await db.SaveChangesAsync();
    await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
    return Results.Ok(ToDto(product));
});

// ── Admin: categories ────────────────────────────────────────────────────────

admin.MapGet("/categories", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var cats = await db.Categories.OrderBy(c => c.SortOrder).ToListAsync();
    var counts = await db.Products.GroupBy(p => p.CategoryId)
        .Select(g => new { g.Key, Count = g.Count() })
        .ToDictionaryAsync(x => x.Key, x => x.Count);
    return Results.Ok(cats.Select(c => new CategoryDto(
        c.Id, c.Name, c.Icon, counts.GetValueOrDefault(c.Id), c.Image)).ToList());
});

admin.MapPost("/categories", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, CategoryRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var name = Clean(body.Name);
    if (name is null) return Err("El nombre es obligatorio.");
    if (await db.Categories.AnyAsync(c => c.Name.ToLower() == name.ToLower()))
        return Err("Ya existe esa categoría.", 409);
    var cat = new Category
    {
        Name = name,
        Icon = Clean(body.Icon) ?? "img/bag.svg",
        Image = Clean(body.Image) ?? "img/category.svg",
        SortOrder = body.SortOrder,
        IsActive = body.IsActive
    };
    db.Categories.Add(cat);
    await db.SaveChangesAsync();
    Audit(db, me, "create", "category", cat.Id, cat.Name + " · orden " + cat.SortOrder);
    await db.SaveChangesAsync();
    return Results.Ok(new CategoryDto(cat.Id, cat.Name, cat.Icon, 0, cat.Image));
});

admin.MapPut("/categories/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, CategoryRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var cat = await db.Categories.FindAsync(id);
    if (cat is null) return Err("Categoría no encontrada.", 404);
    var name = Clean(body.Name);
    if (name is null) return Err("El nombre es obligatorio.");
    if (await db.Categories.AnyAsync(c => c.Name.ToLower() == name.ToLower() && c.Id != id))
        return Err("Ya existe esa categoría.", 409);
    cat.Name = name;
    cat.Icon = Clean(body.Icon) ?? cat.Icon;
    cat.Image = Clean(body.Image) ?? cat.Image;
    cat.SortOrder = body.SortOrder;
    cat.IsActive = body.IsActive;
    await db.SaveChangesAsync();
    Audit(db, me, "update", "category", cat.Id, cat.Name + " · orden " + cat.SortOrder +
        (cat.IsActive ? " · activa" : " · oculta"));
    await db.SaveChangesAsync();
    return Results.Ok(new CategoryDto(cat.Id, cat.Name, cat.Icon, 0, cat.Image));
});

admin.MapDelete("/categories/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var cat = await db.Categories.FindAsync(id);
    if (cat is null) return Err("Categoría no encontrada.", 404);
    if (await db.Products.AnyAsync(p => p.CategoryId == id))
        return Err("No puedes borrar una categoría con productos. Muévelos a otra categoría primero.", 409);
    db.Categories.Remove(cat);
    Audit(db, me, "delete", "category", id, cat.Name);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

// ── Admin: orders ────────────────────────────────────────────────────────────

admin.MapGet("/orders", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db,
    string? status, string? search, DateTime? from, DateTime? to,
    int page = 1, int pageSize = 25, bool paged = false) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.Orders.AsQueryable();
    var statuses = new[] { "Pending", "Paid", "Shipped", "Delivered", "Cancelled" };
    var normalizedStatus = status is null ? null :
        statuses.FirstOrDefault(s => s.Equals(status, StringComparison.OrdinalIgnoreCase));
    if (normalizedStatus is not null)
        query = query.Where(o => o.Status == normalizedStatus);
    var term = Clean(search)?.ToLowerInvariant();
    if (term is not null)
        query = query.Where(o => o.Number.ToLower().Contains(term) ||
                                 o.CustomerName.ToLower().Contains(term) ||
                                 o.Email.ToLower().Contains(term) ||
                                 o.TrackingNumber.ToLower().Contains(term));
    if (from.HasValue) query = query.Where(o => o.CreatedAt >= from.Value.Date);
    if (to.HasValue) query = query.Where(o => o.CreatedAt < to.Value.Date.AddDays(1));

    if (!paged)
    {
        var all = await query.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
            .OrderByDescending(o => o.Id).ToListAsync();
        return Results.Ok(all.Select(ToOrderDto).ToList());
    }

    page = Math.Max(1, page);
    pageSize = Math.Clamp(pageSize, 5, 100);
    var total = await query.CountAsync();
    var revenue = await query.Where(o => o.Status != "Cancelled").SumAsync(o => o.Total);
    var counts = await db.Orders.GroupBy(o => o.Status)
        .Select(g => new { status = g.Key, count = g.Count() }).ToListAsync();
    var items = await query.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .OrderByDescending(o => o.Id)
        .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
    return Results.Ok(new
    {
        items = items.Select(ToOrderDto).ToList(),
        total, page, pageSize,
        pages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)pageSize),
        revenue,
        statusCounts = counts.ToDictionary(c => c.status, c => c.count, StringComparer.OrdinalIgnoreCase)
    });
});

admin.MapGet("/orders/{id:int}", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).FirstOrDefaultAsync(o => o.Id == id);
    return order is null ? Err("Pedido no encontrado.", 404) : Results.Ok(ToOrderDto(order));
});

admin.MapPatch("/orders/{id:int}/status", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, int id, StatusRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var allowed = new[] { "Pending", "Paid", "Shipped", "Delivered", "Cancelled" };
    var status = Clean(body.Status);
    if (status is null || !allowed.Contains(status, StringComparer.OrdinalIgnoreCase))
        return Err("Estado no válido.");
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null) return Err("Pedido no encontrado.", 404);
    var before = order.Status;
    await ApplyOrderStatusAsync(db, order, status);
    AddOrderEvent(order, order.Status, "Estado actualizado por administrador", me.Email);
    Audit(db, me, "status", "order", order.Id, order.Number + ": " + before + " → " + order.Status);
    await db.SaveChangesAsync();
    var becameShipped = !before.Equals("Shipped", StringComparison.OrdinalIgnoreCase) &&
        order.Status.Equals("Shipped", StringComparison.OrdinalIgnoreCase);
    var becameDelivered = !before.Equals("Delivered", StringComparison.OrdinalIgnoreCase) &&
        order.Status.Equals("Delivered", StringComparison.OrdinalIgnoreCase);
    var becameCancelled = !before.Equals("Cancelled", StringComparison.OrdinalIgnoreCase) &&
        order.Status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase);
    if (becameShipped)
    {
        var (subject, html) = EmailTemplates.OrderShipped(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    if (becameDelivered)
    {
        var (subject, html) = EmailTemplates.OrderDelivered(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    if (becameCancelled)
    {
        var (subject, html) = EmailTemplates.OrderCancelled(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
        foreach (var item in order.Items)
        {
            var product = await db.Products.FindAsync(item.ProductId);
            if (product is not null)
                await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
        }
    }
    return Results.Ok(ToOrderDto(order));
});

admin.MapPatch("/orders/{id:int}/tracking", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, TrackingRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null) return Err("Pedido no encontrado.", 404);
    var carrier = Clean(body.Carrier) ?? "";
    var tracking = Clean(body.TrackingNumber) ?? "";
    if (carrier.Length > 100 || tracking.Length > 100)
        return Err("Los datos de seguimiento son demasiado largos.");
    order.Carrier = carrier;
    order.TrackingNumber = tracking;
    AddOrderEvent(order, order.Status,
        "Seguimiento actualizado" + (tracking.Length > 0 ? ": " + carrier + " " + tracking : ""),
        me.Email);
    Audit(db, me, "tracking", "order", order.Id,
        order.Number + ": " + carrier + (tracking.Length > 0 ? " " + tracking : ""));
    await db.SaveChangesAsync();
    return Results.Ok(ToOrderDto(order));
});

admin.MapPatch("/orders/{id:int}/notes", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, OrderNotesRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .FirstOrDefaultAsync(o => o.Id == id);
    if (order is null) return Err("Pedido no encontrado.", 404);
    var note = Clean(body.AdminNote) ?? "";
    if (note.Length > 1000) return Err("La nota interna es demasiado larga.");
    order.AdminNote = note;
    Audit(db, me, "notes", "order", order.Id, order.Number + ": " + note);
    await db.SaveChangesAsync();
    return Results.Ok(ToOrderDto(order));
});

admin.MapPost("/orders/bulk-status", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, BulkStatusRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var allowed = new[] { "Pending", "Paid", "Shipped", "Delivered", "Cancelled" };
    var status = Clean(body.Status);
    if (status is null || !allowed.Contains(status, StringComparer.OrdinalIgnoreCase))
        return Err("Estado no válido.");
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un pedido.");
    if (ids.Length > 200) return Err("Máximo 200 pedidos por operación.");
    var orders = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).Where(o => ids.Contains(o.Id)).ToListAsync();
    if (orders.Count == 0) return Err("No se encontraron los pedidos.", 404);
    var newlyShipped = orders
        .Where(o => !o.Status.Equals("Shipped", StringComparison.OrdinalIgnoreCase) &&
                    status.Equals("Shipped", StringComparison.OrdinalIgnoreCase))
        .ToList();
    var newlyDelivered = orders
        .Where(o => !o.Status.Equals("Delivered", StringComparison.OrdinalIgnoreCase) &&
                    status.Equals("Delivered", StringComparison.OrdinalIgnoreCase))
        .ToList();
    var newlyCancelled = orders
        .Where(o => !o.Status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase) &&
                    status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase))
        .ToList();
    foreach (var order in orders)
    {
        await ApplyOrderStatusAsync(db, order, status);
        AddOrderEvent(order, order.Status, "Estado actualizado en lote", me.Email);
    }
    Audit(db, me, "bulk-status", "order", string.Join(",", orders.Select(o => o.Id)),
        orders.Count + " pedidos → " + status);
    await db.SaveChangesAsync();
    foreach (var order in newlyShipped)
    {
        var (subject, html) = EmailTemplates.OrderShipped(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    foreach (var order in newlyDelivered)
    {
        var (subject, html) = EmailTemplates.OrderDelivered(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
    }
    foreach (var order in newlyCancelled)
    {
        var (subject, html) = EmailTemplates.OrderCancelled(order, PublicOrigin(ctx));
        await mailer.SendAsync(order.Email, subject, html);
        foreach (var item in order.Items)
        {
            var product = await db.Products.FindAsync(item.ProductId);
            if (product is not null)
                await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
        }
    }
    return Results.Ok(new { updated = orders.Count, status });
});

admin.MapPost("/orders/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un pedido.");
    if (ids.Length > 200) return Err("Máximo 200 pedidos por operación.");
    var orders = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).Where(o => ids.Contains(o.Id)).ToListAsync();
    if (orders.Count == 0) return Err("No se encontraron los pedidos.", 404);
    foreach (var order in orders) db.OrderItems.RemoveRange(order.Items);
    db.Orders.RemoveRange(orders);
    Audit(db, me, "bulk-delete", "order", string.Join(",", orders.Select(o => o.Id)),
        orders.Count + " pedidos: " + string.Join(", ", orders.Select(o => o.Number).Take(8)));
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = orders.Count });
});

admin.MapDelete("/orders/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var order = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).FirstOrDefaultAsync(o => o.Id == id);
    if (order is null) return Err("Pedido no encontrado.", 404);
    db.OrderItems.RemoveRange(order.Items);
    db.Orders.Remove(order);
    Audit(db, me, "delete", "order", id, order.Number);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

// ── Admin: returns & refunds ────────────────────────────────────────────────

admin.MapGet("/returns", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db,
    string? status, string? search, int page = 1, int pageSize = 25, bool paged = true) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.ReturnRequests.Include(r => r.Order).Include(r => r.Items).AsQueryable();
    var statuses = new[] { "Requested", "Approved", "Rejected", "Refunded", "Cancelled" };
    var normalized = status is null ? null :
        statuses.FirstOrDefault(s => s.Equals(status, StringComparison.OrdinalIgnoreCase));
    if (normalized is not null) query = query.Where(r => r.Status == normalized);
    var term = Clean(search)?.ToLowerInvariant();
    if (term is not null)
        query = query.Where(r => (r.Order != null && (r.Order.Number.ToLower().Contains(term) ||
                                                       r.Order.CustomerName.ToLower().Contains(term))) ||
                                 r.Email.ToLower().Contains(term) ||
                                 r.Reason.ToLower().Contains(term) ||
                                 r.Items.Any(i => i.ProductName.ToLower().Contains(term)));

    if (!paged)
    {
        var all = await query.OrderByDescending(r => r.Id).ToListAsync();
        return Results.Ok(all.Select(ToAdminReturnDto).ToList());
    }

    page = Math.Max(1, page);
    pageSize = Math.Clamp(pageSize, 5, 100);
    var total = await query.CountAsync();
    var counts = await db.ReturnRequests.GroupBy(r => r.Status)
        .Select(g => new { status = g.Key, count = g.Count() }).ToListAsync();
    var refundedTotal = await db.ReturnRequests.Where(r => r.Status == "Refunded")
        .SumAsync(r => (decimal?)r.RefundAmount) ?? 0m;
    var items = await query.OrderByDescending(r => r.Id)
        .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
    return Results.Ok(new
    {
        items = items.Select(ToAdminReturnDto).ToList(),
        total, page, pageSize,
        pages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)pageSize),
        counts = counts.ToDictionary(c => c.status, c => c.count, StringComparer.OrdinalIgnoreCase),
        refundedTotal
    });
});

admin.MapGet("/returns/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var ret = await db.ReturnRequests.Include(r => r.Order).Include(r => r.Items)
        .FirstOrDefaultAsync(r => r.Id == id);
    return ret is null ? Err("Devolución no encontrada.", 404) : Results.Ok(ToAdminReturnDto(ret));
});

admin.MapPatch("/returns/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer,
    int id, ReturnUpdateRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ret = await db.ReturnRequests.Include(r => r.Order).Include(r => r.Items)
        .FirstOrDefaultAsync(r => r.Id == id);
    if (ret?.Order is null) return Err("Devolución no encontrada.", 404);

    if (body.AdminNote is not null)
    {
        var note = Clean(body.AdminNote) ?? "";
        if (note.Length > 1000) return Err("La nota interna es demasiado larga.");
        ret.AdminNote = note;
    }

    var requestedStatus = Clean(body.Status);
    var changed = false;
    if (requestedStatus is not null)
    {
        var statuses = new[] { "Requested", "Approved", "Rejected", "Refunded", "Cancelled" };
        var next = statuses.FirstOrDefault(s => s.Equals(requestedStatus, StringComparison.OrdinalIgnoreCase));
        if (next is null) return Err("Estado de devolución no válido.");
        if (ret.Status is "Refunded" or "Cancelled")
            return Err("Esta devolución ya está cerrada.", 409);
        if (next == "Requested") return Err("La devolución ya está en revisión.");
        if (next == ret.Status) return Err("La devolución ya está en ese estado.", 409);
        if (next == "Approved" && ret.Status != "Requested")
            return Err("Solo se pueden aprobar devoluciones pendientes.", 409);
        if (next == "Rejected" && ret.Status is not ("Requested" or "Approved"))
            return Err("Esta devolución no se puede rechazar.", 409);
        if (next == "Refunded" && ret.Status is not ("Requested" or "Approved"))
            return Err("Esta devolución no se puede reembolsar.", 409);

        var before = ret.Status;
        ret.Status = next;
        ret.UpdatedAt = DateTime.UtcNow;
        changed = true;
        AddOrderEvent(ret.Order, "Return " + next.ToLowerInvariant(),
            "Devolución " + next.ToLowerInvariant() + " por administrador",
            me.Email);
        Audit(db, me, "return-" + next.ToLowerInvariant(), "order", ret.OrderId,
            ret.Order.Number + ": " + before + " → " + next + " · " +
            ret.RefundAmount.ToString("0.00", CultureInfo.InvariantCulture));

        if (next == "Refunded")
        {
            foreach (var item in ret.Items)
            {
                var product = await db.Products.FindAsync(item.ProductId);
                if (product is not null) product.Stock += item.Quantity;
            }
        }
    }

    await db.SaveChangesAsync();

    if (changed)
    {
        try
        {
            var (subject, html) = ret.Status switch
            {
                "Approved" => EmailTemplates.ReturnApproved(ret, ret.Order, PublicOrigin(ctx)),
                "Rejected" => EmailTemplates.ReturnRejected(ret, ret.Order, PublicOrigin(ctx)),
                "Refunded" => EmailTemplates.ReturnRefunded(ret, ret.Order, PublicOrigin(ctx)),
                _ => EmailTemplates.ReturnRequested(ret, ret.Order, PublicOrigin(ctx))
            };
            await mailer.SendAsync(ret.Order.Email, subject, html);
        }
        catch (Exception ex)
        {
            app.Logger.LogWarning(ex, "No se pudo enviar el email de devolución {Id}.", ret.Id);
        }
        if (ret.Status == "Refunded")
        {
            foreach (var item in ret.Items)
            {
                var product = await db.Products.FindAsync(item.ProductId);
                if (product is not null)
                    await NotifyRestockedAsync(db, mailer, product, PublicOrigin(ctx));
            }
        }
    }
    return Results.Ok(ToAdminReturnDto(ret));
});

// ── Admin: users ─────────────────────────────────────────────────────────────

admin.MapGet("/users", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db,
    string? role, string? status, string? search,
    int page = 1, int pageSize = 25, bool paged = false) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.Users.AsQueryable();
    var normalizedRole = role is null ? null :
        new[] { "Admin", "Customer" }.FirstOrDefault(r => r.Equals(role, StringComparison.OrdinalIgnoreCase));
    if (normalizedRole is not null)
        query = query.Where(u => u.Role == normalizedRole);
    if (status is not null)
    {
        if (status.Equals("active", StringComparison.OrdinalIgnoreCase)) query = query.Where(u => u.IsActive);
        else if (status.Equals("disabled", StringComparison.OrdinalIgnoreCase) ||
                 status.Equals("inactive", StringComparison.OrdinalIgnoreCase)) query = query.Where(u => !u.IsActive);
    }
    var term = Clean(search)?.ToLowerInvariant();
    if (term is not null)
        query = query.Where(u => u.Name.ToLower().Contains(term) || u.Email.ToLower().Contains(term));

    if (!paged)
    {
        var all = await query.OrderBy(u => u.Id).ToListAsync();
        return Results.Ok(all.Select(ToUserDto).ToList());
    }

    page = Math.Max(1, page);
    pageSize = Math.Clamp(pageSize, 5, 100);
    var total = await query.CountAsync();
    var items = await query.OrderBy(u => u.Id)
        .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
    var allUsers = await db.Users.CountAsync();
    var admins = await db.Users.CountAsync(u => u.Role == "Admin");
    var disabled = await db.Users.CountAsync(u => !u.IsActive);
    return Results.Ok(new
    {
        items = items.Select(ToUserDto).ToList(),
        total, page, pageSize,
        pages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)pageSize),
        counts = new { all = allUsers, admins, customers = allUsers - admins, disabled }
    });
});

admin.MapGet("/users/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var user = await db.Users.FindAsync(id);
    if (user is null) return Err("Usuario no encontrado.", 404);
    var key = "user:" + id;
    var orders = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items)
        .Where(o => o.CartKey == key).OrderByDescending(o => o.Id).ToListAsync();
    var spent = orders.Where(o => o.Status != "Cancelled").Sum(o => o.Total);
    var addresses = await db.Addresses.Where(a => a.UserId == id)
        .OrderByDescending(a => a.IsDefault).ThenByDescending(a => a.Id).ToListAsync();
    return Results.Ok(new
    {
        user = ToUserDto(user),
        ordersCount = orders.Count,
        totalSpent = spent,
        lastOrderAt = orders.Count == 0 ? (DateTime?)null : orders[0].CreatedAt,
        addresses = addresses.Select(ToAddressDto).ToList(),
        orders = orders.Take(20).Select(ToOrderDto).ToList()
    });
});

admin.MapPost("/users", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, RegisterRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var name = Clean(body.Name);
    var email = Clean(body.Email)?.ToLowerInvariant();
    var password = body.Password ?? "";
    if (name is null || !IsEmail(email)) return Err("Datos no válidos.");
    if (PasswordPolicy.IsWeak(password))
        return Err("La contraseña debe tener al menos 8 caracteres y no ser demasiado común.");
    if (await db.Users.AnyAsync(u => u.Email == email)) return Err("Ese email ya está registrado.", 409);
    var user = new User { Name = name, Email = email!, PasswordHash = PasswordHelper.Hash(password), Role = "Customer", EmailVerified = true };
    db.Users.Add(user);
    await db.SaveChangesAsync();
    Audit(db, me, "create", "user", user.Id, user.Name + " · " + user.Email);
    await db.SaveChangesAsync();
    return Results.Ok(ToUserDto(user));
});

admin.MapPatch("/users/{id:int}/role", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, RoleRequest body) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (!AuthService.IsAdmin(me)) return Err("No autorizado.", 403);
    var role = Clean(body.Role);
    if (role is null || !new[] { "Admin", "Customer" }.Contains(role, StringComparer.OrdinalIgnoreCase))
        return Err("Rol no válido.");
    var user = await db.Users.FindAsync(id);
    if (user is null) return Err("Usuario no encontrado.", 404);
    if (user.Id == me!.Id && role.Equals("Customer", StringComparison.OrdinalIgnoreCase))
        return Err("No puedes quitarte el rol de administrador a ti mismo.");
    var before = user.Role;
    user.Role = role;
    await db.SaveChangesAsync();
    Audit(db, me, "role", "user", user.Id, user.Email + ": " + before + " → " + user.Role);
    await db.SaveChangesAsync();
    return Results.Ok(ToUserDto(user));
});

admin.MapPatch("/users/{id:int}/active", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, StatusRequest body) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (!AuthService.IsAdmin(me)) return Err("No autorizado.", 403);
    var user = await db.Users.FindAsync(id);
    if (user is null) return Err("Usuario no encontrado.", 404);
    if (user.Id == me!.Id) return Err("No puedes desactivar tu propia cuenta.");
    user.IsActive = body.Status?.Equals("active", StringComparison.OrdinalIgnoreCase) == true;
    await db.SaveChangesAsync();
    Audit(db, me, "active", "user", user.Id, user.Email + (user.IsActive ? ": activada" : ": desactivada"));
    await db.SaveChangesAsync();
    return Results.Ok(ToUserDto(user));
});

admin.MapDelete("/users/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await auth.ResolveAsync(ctx);
    if (!AuthService.IsAdmin(me)) return Err("No autorizado.", 403);
    var user = await db.Users.FindAsync(id);
    if (user is null) return Err("Usuario no encontrado.", 404);
    if (user.Id == me!.Id) return Err("No puedes borrar tu propia cuenta.");
    var sessions = await db.Sessions.Where(s => s.UserId == id).ToListAsync();
    db.Sessions.RemoveRange(sessions);
    var resets = await db.PasswordResetTokens.Where(t => t.UserId == id).ToListAsync();
    db.PasswordResetTokens.RemoveRange(resets);
    db.Users.Remove(user);
    Audit(db, me, "delete", "user", id, user.Email);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/users/bulk-active", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkStatusRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0 && id != me.Id).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un usuario (no puedes incluir tu cuenta).");
    if (ids.Length > 200) return Err("Máximo 200 usuarios por operación.");
    var active = body.Status?.Equals("active", StringComparison.OrdinalIgnoreCase) == true;
    var users = await db.Users.Where(u => ids.Contains(u.Id)).ToListAsync();
    if (users.Count == 0) return Err("No se encontraron los usuarios.", 404);
    foreach (var user in users) user.IsActive = active;
    Audit(db, me, active ? "bulk-enable" : "bulk-disable", "user",
        string.Join(",", users.Select(u => u.Id)), users.Count + " usuarios");
    await db.SaveChangesAsync();
    return Results.Ok(new { updated = users.Count, active });
});

admin.MapPost("/users/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0 && id != me.Id).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un usuario (no puedes incluir tu cuenta).");
    if (ids.Length > 200) return Err("Máximo 200 usuarios por operación.");
    var users = await db.Users.Where(u => ids.Contains(u.Id)).ToListAsync();
    if (users.Count == 0) return Err("No se encontraron los usuarios.", 404);
    var sessions = await db.Sessions.Where(s => ids.Contains(s.UserId)).ToListAsync();
    db.Sessions.RemoveRange(sessions);
    var resets = await db.PasswordResetTokens.Where(t => ids.Contains(t.UserId)).ToListAsync();
    db.PasswordResetTokens.RemoveRange(resets);
    db.Users.RemoveRange(users);
    Audit(db, me, "bulk-delete", "user", string.Join(",", users.Select(u => u.Id)),
        users.Count + " usuarios: " + string.Join(", ", users.Select(u => u.Email).Take(8)));
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = users.Count });
});

// ── Admin: site & newsletter ─────────────────────────────────────────────────

admin.MapGet("/site", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    return Results.Ok(ToSiteDto(await db.SiteSettings.FirstAsync(s => s.Id == 1)));
});

admin.MapPut("/site", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, SiteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var site = await db.SiteSettings.FirstAsync(s => s.Id == 1);
    if (Clean(body.Brand) is { } brand) site.Brand = brand;
    if (Clean(body.Tagline) is { } tagline) site.Tagline = tagline;
    if (Clean(body.HeaderWord) is { } word) site.HeaderWord = word;
    if (Clean(body.CtaHeading) is { } heading) site.CtaHeading = heading;
    if (Clean(body.CtaTitle) is { } title) site.CtaTitle = title;
    if (Clean(body.CtaText) is { } text) site.CtaText = text;
    if (Clean(body.FooterCopyright) is { } copyright) site.FooterCopyright = copyright;
    if (Clean(body.ContactEmail) is { } contact) site.ContactEmail = contact;
    if (Clean(body.SupportText) is { } support) site.SupportText = support;
    if (body.FreeShippingThreshold.HasValue) site.FreeShippingThreshold = Math.Max(0, body.FreeShippingThreshold.Value);
    if (body.ShippingFee.HasValue) site.ShippingFee = Math.Max(0, body.ShippingFee.Value);
    if (body.TaxRate.HasValue) site.TaxRate = Math.Clamp(body.TaxRate.Value, 0, 1);
    if (body.Rates is not null)
    {
        var rates = ParseRates(site.CurrencyRates);
        foreach (var pair in body.Rates)
            if (rates.ContainsKey(pair.Key) && pair.Value > 0 && pair.Value <= 100000)
                rates[pair.Key] = pair.Value;
        rates["USD"] = 1m; // the catalog is priced in USD
        site.CurrencyRates = JsonSerializer.Serialize(rates);
    }
    await db.SaveChangesAsync();
    Audit(db, me, "update", "site", 1,
        "Envío gratis desde " + site.FreeShippingThreshold.ToString("0.00", CultureInfo.InvariantCulture) +
        " · tarifa " + site.ShippingFee.ToString("0.00", CultureInfo.InvariantCulture) +
        " · impuesto " + (site.TaxRate * 100).ToString("0.##", CultureInfo.InvariantCulture) + "%" +
        " · 1 USD = " + ParseRates(site.CurrencyRates)["EUR"].ToString("0.####", CultureInfo.InvariantCulture) + " EUR");
    await db.SaveChangesAsync();
    return Results.Ok(ToSiteDto(site));
});

admin.MapGet("/newsletter", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var subs = await db.NewsletterSubscribers.OrderByDescending(n => n.Id).ToListAsync();
    return Results.Ok(subs.Select(n => new { n.Id, n.Email, n.CreatedAt }).ToList());
});

admin.MapDelete("/newsletter/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var sub = await db.NewsletterSubscribers.FindAsync(id);
    if (sub is null) return Err("Suscriptor no encontrado.", 404);
    db.NewsletterSubscribers.Remove(sub);
    Audit(db, me, "delete", "newsletter", id, sub.Email);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/newsletter/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un suscriptor.");
    if (ids.Length > 500) return Err("Máximo 500 suscriptores por operación.");
    var subs = await db.NewsletterSubscribers.Where(n => ids.Contains(n.Id)).ToListAsync();
    if (subs.Count == 0) return Err("No se encontraron los suscriptores.", 404);
    db.NewsletterSubscribers.RemoveRange(subs);
    Audit(db, me, "bulk-delete", "newsletter", string.Join(",", subs.Select(s => s.Id)),
        subs.Count + " suscriptores: " + string.Join(", ", subs.Select(s => s.Email).Take(8)));
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = subs.Count });
});

admin.MapPost("/newsletter/campaign", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer, CampaignRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var subject = Clean(body.Subject);
    var message = Clean(body.Body);
    if (subject is null || subject.Length < 3) return Err("Escribe un asunto de al menos 3 caracteres.");
    if (subject.Length > 160) return Err("El asunto es demasiado largo.");
    if (message is null || message.Length < 10) return Err("Escribe un mensaje de al menos 10 caracteres.");
    if (message.Length > 4000) return Err("El mensaje es demasiado largo.");
    var subscribers = await db.NewsletterSubscribers.OrderBy(n => n.Id).Take(1000).ToListAsync();
    if (subscribers.Count == 0) return Err("No hay suscriptores a los que enviar la campaña.");
    var origin = PublicOrigin(ctx);
    var sent = 0;
    foreach (var subscriber in subscribers)
    {
        if (string.IsNullOrWhiteSpace(subscriber.Token))
        {
            subscriber.Token = PasswordResetHelper.CreateToken();
            await db.SaveChangesAsync();
        }
        var unsubscribe = origin + "/unsubscribe.html?token=" + Uri.EscapeDataString(subscriber.Token);
        var (mailSubject, html) = EmailTemplates.NewsletterCampaign(
            subscriber.Email, subject, message, origin, unsubscribe);
        await mailer.SendAsync(subscriber.Email, mailSubject, html);
        sent++;
    }
    Audit(db, me, "campaign", "newsletter", 0,
        subject + " · " + sent + " suscriptores");
    await db.SaveChangesAsync();
    return Results.Ok(new { sent, total = subscribers.Count, subject });
});

// ── Admin: contact inbox ────────────────────────────────────────────────────

admin.MapGet("/messages", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, string? status, string? search) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.ContactMessages.AsQueryable();
    if (status == "unread") query = query.Where(m => !m.IsRead);
    else if (status == "read") query = query.Where(m => m.IsRead);
    var term = Clean(search)?.ToLowerInvariant();
    if (term is not null)
        query = query.Where(m => m.Name.ToLower().Contains(term) ||
                                 m.Email.ToLower().Contains(term) ||
                                 m.Subject.ToLower().Contains(term) ||
                                 m.Body.ToLower().Contains(term));
    var items = await query.OrderByDescending(m => m.Id).Take(500).ToListAsync();
    return Results.Ok(items.Select(ToContactDto).ToList());
});

admin.MapPatch("/messages/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, MessageReadRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var message = await db.ContactMessages.FindAsync(id);
    if (message is null) return Err("Mensaje no encontrado.", 404);
    message.IsRead = body.IsRead ?? true;
    await db.SaveChangesAsync();
    return Results.Ok(ToContactDto(message));
});

admin.MapPost("/messages/{id:int}/reply", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, EmailService mailer,
    int id, MessageReplyRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var message = await db.ContactMessages.FindAsync(id);
    if (message is null) return Err("Mensaje no encontrado.", 404);
    var reply = Clean(body.Body);
    if (reply is null || reply.Length < 2) return Err("Escribe una respuesta.");
    if (reply.Length > 4000) return Err("La respuesta es demasiado larga.");
    message.Reply = reply;
    message.RepliedAt = DateTime.UtcNow;
    message.IsRead = true;
    Audit(db, me, "reply", "message", message.Id, message.Subject + " · " + message.Email);
    await db.SaveChangesAsync();
    var (subject, html) = EmailTemplates.ContactReply(message, reply, PublicOrigin(ctx));
    await mailer.SendAsync(message.Email, subject, html);
    return Results.Ok(ToContactDto(message));
});

admin.MapDelete("/messages/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var message = await db.ContactMessages.FindAsync(id);
    if (message is null) return Err("Mensaje no encontrado.", 404);
    db.ContactMessages.Remove(message);
    Audit(db, me, "delete", "message", id, message.Subject + " · " + message.Email);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/messages/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un mensaje.");
    if (ids.Length > 500) return Err("Máximo 500 mensajes por operación.");
    var messages = await db.ContactMessages.Where(m => ids.Contains(m.Id)).ToListAsync();
    if (messages.Count == 0) return Err("No se encontraron los mensajes.", 404);
    db.ContactMessages.RemoveRange(messages);
    Audit(db, me, "bulk-delete", "message", string.Join(",", messages.Select(m => m.Id)),
        messages.Count + " mensajes");
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = messages.Count });
});

// ── Admin: stock notifications ──────────────────────────────────────────────

admin.MapGet("/stock-notifications", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, string? status) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var query = db.StockNotifications.Include(n => n.Product).AsQueryable();
    if (status == "pending") query = query.Where(n => n.NotifiedAt == null);
    else if (status == "notified") query = query.Where(n => n.NotifiedAt != null);
    var items = await query.OrderByDescending(n => n.Id).Take(500).ToListAsync();
    return Results.Ok(items.Select(n => new StockAlertDto(
        n.Id, n.ProductId, n.Product?.Name ?? "Producto eliminado", n.Email,
        n.CreatedAt, n.NotifiedAt)).ToList());
});

admin.MapDelete("/stock-notifications/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var alert = await db.StockNotifications.FindAsync(id);
    if (alert is null) return Err("Aviso no encontrado.", 404);
    db.StockNotifications.Remove(alert);
    Audit(db, me, "delete", "stock-alert", id, alert.Email);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

admin.MapPost("/stock-notifications/bulk-delete", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, BulkDeleteRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var ids = body.Ids?.Where(id => id > 0).Distinct().ToArray();
    if (ids is null || ids.Length == 0) return Err("Selecciona al menos un aviso.");
    if (ids.Length > 500) return Err("Máximo 500 avisos por operación.");
    var alerts = await db.StockNotifications.Where(n => ids.Contains(n.Id)).ToListAsync();
    if (alerts.Count == 0) return Err("No se encontraron los avisos.", 404);
    db.StockNotifications.RemoveRange(alerts);
    Audit(db, me, "bulk-delete", "stock-alert", string.Join(",", alerts.Select(a => a.Id)),
        alerts.Count + " avisos");
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = alerts.Count });
});

// ── Admin: coupons ───────────────────────────────────────────────────────────

static CouponDto ToCouponDto(Coupon c) => new(
    c.Id, c.Code, c.Percent, c.Amount, c.MinSubtotal, c.FreeShipping, c.ExpiresAt,
    c.IsActive, c.MaxUses, c.UsedCount);

admin.MapGet("/coupons", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    var coupons = await db.Coupons.OrderBy(c => c.Id).ToListAsync();
    return Results.Ok(coupons.Select(ToCouponDto).ToList());
});

admin.MapPost("/coupons", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db, CouponRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var code = Clean(body.Code)?.ToUpperInvariant();
    if (code is null || code.Length < 3) return Err("El código debe tener al menos 3 caracteres.");
    if (body.Percent < 0 || body.Amount < 0) return Err("El descuento no puede ser negativo.");
    if (await db.Coupons.AnyAsync(c => c.Code == code)) return Err("Ese código ya existe.", 409);
    var coupon = new Coupon
    {
        Code = code, Percent = body.Percent, Amount = body.Amount,
        MinSubtotal = Math.Max(0, body.MinSubtotal), FreeShipping = body.FreeShipping,
        ExpiresAt = body.ExpiresAt, IsActive = body.IsActive,
        MaxUses = Math.Max(0, body.MaxUses)
    };
    db.Coupons.Add(coupon);
    await db.SaveChangesAsync();
    Audit(db, me, "create", "coupon", coupon.Id,
        coupon.Code + " · " + (coupon.Percent > 0 ? coupon.Percent + "%" : coupon.Amount.ToString("0.00", CultureInfo.InvariantCulture)));
    await db.SaveChangesAsync();
    return Results.Ok(ToCouponDto(coupon));
});

admin.MapPut("/coupons/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id, CouponRequest body) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var coupon = await db.Coupons.FindAsync(id);
    if (coupon is null) return Err("Cupón no encontrado.", 404);
    var code = Clean(body.Code)?.ToUpperInvariant();
    if (code is null || code.Length < 3) return Err("El código debe tener al menos 3 caracteres.");
    if (await db.Coupons.AnyAsync(c => c.Code == code && c.Id != id)) return Err("Ese código ya existe.", 409);
    coupon.Code = code;
    coupon.Percent = Math.Max(0, body.Percent);
    coupon.Amount = Math.Max(0, body.Amount);
    coupon.MinSubtotal = Math.Max(0, body.MinSubtotal);
    coupon.FreeShipping = body.FreeShipping;
    coupon.ExpiresAt = body.ExpiresAt;
    coupon.IsActive = body.IsActive;
    coupon.MaxUses = Math.Max(0, body.MaxUses);
    await db.SaveChangesAsync();
    Audit(db, me, "update", "coupon", coupon.Id,
        coupon.Code + " · " + (coupon.IsActive ? "activo" : "desactivado"));
    await db.SaveChangesAsync();
    return Results.Ok(ToCouponDto(coupon));
});

admin.MapDelete("/coupons/{id:int}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, int id) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var coupon = await db.Coupons.FindAsync(id);
    if (coupon is null) return Err("Cupón no encontrado.", 404);
    db.Coupons.Remove(coupon);
    Audit(db, me, "delete", "coupon", id, coupon.Code);
    await db.SaveChangesAsync();
    return Results.Ok(new { deleted = id });
});

// ── Admin: CSV exports ──────────────────────────────────────────────────────

admin.MapGet("/export/{type}", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, string type) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    string csv;
    string name;
    switch (type.ToLowerInvariant())
    {
        case "products":
            var products = await db.Products.Include(p => p.Category).OrderBy(p => p.Id).ToListAsync();
            csv = ToCsv(
                new[] { "id", "name", "category", "price", "old_price", "stock", "rating", "reviews", "active", "featured", "created_at" },
                products.Select(p => new object?[]
                {
                    p.Id, p.Name, p.Category?.Name, p.Price, p.OldPrice, p.Stock,
                    p.Rating, p.ReviewCount, p.IsActive, p.Featured, p.CreatedAt
                }));
            name = "products";
            break;
        case "orders":
            var orders = await db.Orders.Include(o => o.Items).Include(o => o.Events).Include(o => o.Returns).ThenInclude(r => r.Items).OrderBy(o => o.Id).ToListAsync();
            csv = ToCsv(
                new[] { "number", "date", "customer", "email", "address", "city", "zip", "payment", "status",
                        "carrier", "tracking", "items", "subtotal", "discount", "shipping", "tax", "total", "coupon" },
                orders.Select(o => new object?[]
                {
                    o.Number, o.CreatedAt, o.CustomerName, o.Email, o.Address, o.City, o.Zip,
                    o.PaymentMethod, o.Status, o.Carrier, o.TrackingNumber,
                    o.Items.Sum(i => i.Quantity), o.Subtotal, o.Discount,
                    o.Shipping, o.Tax, o.Total, o.CouponCode
                }));
            name = "orders";
            break;
        case "users":
            var users = await db.Users.OrderBy(u => u.Id).ToListAsync();
            csv = ToCsv(
                new[] { "id", "name", "email", "role", "active", "created_at" },
                users.Select(u => new object?[] { u.Id, u.Name, u.Email, u.Role, u.IsActive, u.CreatedAt }));
            name = "users";
            break;
        case "returns":
            var returns = await db.ReturnRequests.Include(r => r.Order).Include(r => r.Items)
                .OrderBy(r => r.Id).ToListAsync();
            csv = ToCsv(
                new[] { "id", "order", "date", "customer", "email", "status", "refund",
                        "items", "reason", "admin_note", "updated_at" },
                returns.Select(r => new object?[]
                {
                    r.Id, r.Order?.Number, r.CreatedAt, r.Order?.CustomerName, r.Email,
                    r.Status, r.RefundAmount,
                    string.Join("; ", r.Items.Select(i => i.Quantity + "x " + i.ProductName)),
                    r.Reason, r.AdminNote, r.UpdatedAt
                }));
            name = "returns";
            break;
        case "subscribers":
        case "newsletter":
            var subs = await db.NewsletterSubscribers.OrderBy(n => n.Id).ToListAsync();
            csv = ToCsv(new[] { "id", "email", "created_at" },
                subs.Select(n => new object?[] { n.Id, n.Email, n.CreatedAt }));
            name = "subscribers";
            break;
        default:
            return Err("Tipo de exportación no válido. Usa products, orders, returns, users o subscribers.", 404);
    }
    ctx.Response.Headers.CacheControl = "no-store";
    var encoding = new UTF8Encoding(true);
    var bytes = encoding.GetPreamble().Concat(encoding.GetBytes(csv)).ToArray();
    return Results.File(bytes, "text/csv; charset=utf-8",
        $"stuffsus-{name}-{DateTime.UtcNow:yyyyMMdd-HHmm}.csv");
});

// ── Admin: audit log ────────────────────────────────────────────────────────

admin.MapGet("/audit", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db,
    int limit = 100, string? entity = null, string? actor = null) =>
{
    if (!await IsAdminAsync(ctx, auth)) return Err("No autorizado.", 403);
    limit = Math.Clamp(limit, 1, 500);
    var query = db.AuditLogs.AsQueryable();
    if (!string.IsNullOrWhiteSpace(entity))
        query = query.Where(a => a.Entity == entity.Trim().ToLowerInvariant());
    if (!string.IsNullOrWhiteSpace(actor))
        query = query.Where(a => a.Actor.Contains(actor.Trim().ToLowerInvariant()));
    var items = await query.OrderByDescending(a => a.Id).Take(limit).ToListAsync();
    return Results.Ok(items.Select(a => new AuditDto(
        a.Id, a.Actor, a.Action, a.Entity, a.EntityId, a.Details, a.CreatedAt)).ToList());
});

// ── Admin: SQLite backup & restore ──────────────────────────────────────────

admin.MapGet("/backup", async Task<IResult> (HttpContext ctx, AuthService auth, AppDbContext db) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    var stamp = DateTime.UtcNow.ToString("yyyyMMdd-HHmmss");
    var fileName = $"stuffsus-{stamp}.db";
    Directory.CreateDirectory(backupsDir);
    var path = Path.Combine(backupsDir, fileName);
#pragma warning disable EF1002 // path is generated by the server under data/backups
    await db.Database.ExecuteSqlRawAsync($"VACUUM INTO '{path.Replace("'", "''")}'");
#pragma warning restore EF1002
    Audit(db, me, "backup", "database", 1, "Copia creada: " + fileName);
    await db.SaveChangesAsync();
    var bytes = await File.ReadAllBytesAsync(path);
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.File(bytes, "application/octet-stream", fileName);
});

admin.MapPost("/restore", async Task<IResult> (
    HttpContext ctx, AuthService auth, AppDbContext db, IFormFile file, string? confirm) =>
{
    var me = await AdminUserAsync(ctx, auth);
    if (me is null) return Err("No autorizado.", 403);
    if (!string.Equals(confirm?.Trim(), "RESTORE", StringComparison.OrdinalIgnoreCase))
        return Err("Escribe RESTORE en el campo de confirmación para restaurar la base de datos.");
    if (file is null || file.Length == 0) return Err("Selecciona un archivo .db");
    if (file.Length > 100L * 1024 * 1024) return Err("La copia no puede superar los 100 MB.");

    var temp = Path.Combine(Path.GetTempPath(), "stuffsus-restore-" + Guid.NewGuid().ToString("N") + ".db");
    await using (var stream = File.Create(temp))
        await file.CopyToAsync(stream);

    try
    {
        var header = new byte[16];
        await using (var probe = File.OpenRead(temp))
            _ = await probe.ReadAsync(header.AsMemory(0, header.Length));
        if (Encoding.ASCII.GetString(header) != "SQLite format 3\0")
            return Err("El archivo no parece una base de datos SQLite válida.");

        await using (var check = new SqliteConnection($"Data Source={temp};Mode=ReadOnly"))
        {
            await check.OpenAsync();
            await using var cmd = check.CreateCommand();
            cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('Products','Orders','Users','SiteSettings')";
            var tables = Convert.ToInt32(await cmd.ExecuteScalarAsync());
            if (tables < 4) return Err("La copia no contiene las tablas de Stuffsus.");
        }

        var backupName = "before-restore-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + ".db";
        var backupPath = Path.Combine(backupsDir, backupName);
        // Flush WAL contents into the main file before copying it.
        db.Database.ExecuteSqlRaw("PRAGMA wal_checkpoint(TRUNCATE);");
        await db.Database.CloseConnectionAsync();
        SqliteConnection.ClearAllPools();
        if (File.Exists(dbPath)) File.Copy(dbPath, backupPath, true);
        File.Copy(temp, dbPath, true);
        foreach (var suffix in new[] { "-wal", "-shm" })
            if (File.Exists(dbPath + suffix)) File.Delete(dbPath + suffix);

        await db.Database.OpenConnectionAsync();
        await EnsureExtraSchema(db);
        Audit(db, me, "restore", "database", 1,
            "Restaurada " + file.FileName + " · copia previa: " + backupName);
        await db.SaveChangesAsync();
        return Results.Ok(new { restored = true, backup = backupName });
    }
    catch (Exception ex)
    {
        return Err("No se pudo restaurar la base de datos: " + ex.Message, 500);
    }
    finally
    {
        try { File.Delete(temp); } catch { /* best effort */ }
    }
});

app.Run();
