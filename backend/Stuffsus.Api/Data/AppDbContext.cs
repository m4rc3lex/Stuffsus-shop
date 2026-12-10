using Microsoft.EntityFrameworkCore;

namespace Stuffsus.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Cart> Carts => Set<Cart>();
    public DbSet<CartItem> CartItems => Set<CartItem>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<LoginSession> Sessions => Set<LoginSession>();
    public DbSet<PasswordResetToken> PasswordResetTokens => Set<PasswordResetToken>();
    public DbSet<SiteSettings> SiteSettings => Set<SiteSettings>();
    public DbSet<NewsletterSubscriber> NewsletterSubscribers => Set<NewsletterSubscriber>();
    public DbSet<WishlistItem> WishlistItems => Set<WishlistItem>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<OrderEvent> OrderEvents => Set<OrderEvent>();
    public DbSet<Address> Addresses => Set<Address>();
    public DbSet<StockNotification> StockNotifications => Set<StockNotification>();
    public DbSet<ContactMessage> ContactMessages => Set<ContactMessage>();
    public DbSet<ReturnRequest> ReturnRequests => Set<ReturnRequest>();
    public DbSet<ReturnItem> ReturnItems => Set<ReturnItem>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<User>().HasIndex(u => u.Email).IsUnique();
        model.Entity<Category>().HasIndex(c => c.Name).IsUnique();
        model.Entity<CartItem>().HasIndex(i => i.CartKey);
        model.Entity<Order>().HasIndex(o => o.Number).IsUnique();
        model.Entity<NewsletterSubscriber>().HasIndex(n => n.Email).IsUnique();
        model.Entity<NewsletterSubscriber>().HasIndex(n => n.Token).IsUnique();
        model.Entity<Coupon>().HasIndex(c => c.Code).IsUnique();
        model.Entity<WishlistItem>().HasIndex(w => w.Key);
        model.Entity<AuditLog>().HasIndex(a => a.CreatedAt);
        model.Entity<PasswordResetToken>().HasIndex(t => t.TokenHash).IsUnique();
        model.Entity<PasswordResetToken>().HasIndex(t => t.UserId);
        model.Entity<Review>().HasIndex(r => new { r.ProductId, r.UserId }).IsUnique();
        model.Entity<Review>().HasIndex(r => new { r.IsApproved, r.CreatedAt });
        model.Entity<Product>().HasIndex(p => p.Slug);
        model.Entity<OrderEvent>().HasIndex(e => e.OrderId);
        model.Entity<Address>().HasIndex(a => a.UserId);
        model.Entity<StockNotification>().HasIndex(n => new { n.ProductId, n.Email }).IsUnique();
        model.Entity<StockNotification>().HasIndex(n => n.NotifiedAt);
        model.Entity<ContactMessage>().HasIndex(m => new { m.IsRead, m.CreatedAt });
        model.Entity<ReturnRequest>().HasIndex(r => r.OrderId);
        model.Entity<ReturnRequest>().HasIndex(r => new { r.Status, r.CreatedAt });
        model.Entity<ReturnItem>().HasIndex(i => i.ReturnRequestId);

        model.Entity<Review>()
            .HasOne(r => r.Product)
            .WithMany()
            .HasForeignKey(r => r.ProductId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Review>()
            .HasOne(r => r.User)
            .WithMany()
            .HasForeignKey(r => r.UserId)
            .OnDelete(DeleteBehavior.SetNull);

        model.Entity<WishlistItem>()
            .HasOne(w => w.Product)
            .WithMany()
            .HasForeignKey(w => w.ProductId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Cart>()
            .HasMany(c => c.Items)
            .WithOne()
            .HasForeignKey(i => i.CartKey)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Order>()
            .HasMany(o => o.Items)
            .WithOne()
            .HasForeignKey(i => i.OrderId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Order>()
            .HasMany(o => o.Events)
            .WithOne(e => e.Order)
            .HasForeignKey(e => e.OrderId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Order>()
            .HasMany(o => o.Returns)
            .WithOne(r => r.Order)
            .HasForeignKey(r => r.OrderId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<ReturnRequest>()
            .HasMany(r => r.Items)
            .WithOne(i => i.ReturnRequest)
            .HasForeignKey(i => i.ReturnRequestId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Address>()
            .HasOne(a => a.User)
            .WithMany()
            .HasForeignKey(a => a.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<StockNotification>()
            .HasOne(n => n.Product)
            .WithMany()
            .HasForeignKey(n => n.ProductId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<Product>()
            .HasOne(p => p.Category)
            .WithMany()
            .HasForeignKey(p => p.CategoryId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
