using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

namespace Stuffsus.Api;

// ── Database entities ────────────────────────────────────────────────────────

public class User
{
    public int Id { get; set; }
    [MaxLength(160)] public string Name { get; set; } = "";
    [MaxLength(200)] public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    [MaxLength(20)] public string Role { get; set; } = "Customer";
    public bool IsActive { get; set; } = true;
    public bool EmailVerified { get; set; }
    [MaxLength(64)] public string VerifyTokenHash { get; set; } = "";
    public DateTime? VerifyTokenExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Category
{
    public int Id { get; set; }
    [MaxLength(80)] public string Name { get; set; } = "";
    [MaxLength(200)] public string Icon { get; set; } = "img/bag.svg";
    [MaxLength(200)] public string Image { get; set; } = "";
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class Product
{
    public int Id { get; set; }
    [MaxLength(160)] public string Name { get; set; } = "";
    [MaxLength(180)] public string Slug { get; set; } = "";
    public string Description { get; set; } = "";
    [Precision(10, 2)] public decimal Price { get; set; }
    [Precision(10, 2)] public decimal? OldPrice { get; set; }
    [MaxLength(300)] public string Image { get; set; } = "";
    public int CategoryId { get; set; }
    public Category? Category { get; set; }
    public double Rating { get; set; } = 4.5;
    public int ReviewCount { get; set; }
    // Seeded/historical aggregate kept apart so approved user reviews can be
    // blended in without losing the original rating shown before v1.4.
    public double BaseRating { get; set; } = 4.5;
    public int BaseReviewCount { get; set; }
    public int Stock { get; set; } = 25;
    public bool IsActive { get; set; } = true;
    public bool Featured { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Cart
{
    [Key] [MaxLength(200)] public string Key { get; set; } = "";
    public List<CartItem> Items { get; set; } = new();
}

public class CartItem
{
    public int Id { get; set; }
    [MaxLength(200)] public string CartKey { get; set; } = "";
    public int ProductId { get; set; }
    public Product? Product { get; set; }
    public int Quantity { get; set; }
}

public class Order
{
    public int Id { get; set; }
    [MaxLength(30)] public string Number { get; set; } = "";
    [MaxLength(200)] public string CustomerName { get; set; } = "";
    [MaxLength(200)] public string Email { get; set; } = "";
    [MaxLength(300)] public string Address { get; set; } = "";
    [MaxLength(100)] public string City { get; set; } = "";
    [MaxLength(20)] public string Zip { get; set; } = "";
    [MaxLength(40)] public string PaymentMethod { get; set; } = "Card";
    [Precision(10, 2)] public decimal Subtotal { get; set; }
    [Precision(10, 2)] public decimal Discount { get; set; }
    [Precision(10, 2)] public decimal Shipping { get; set; }
    [Precision(10, 2)] public decimal Tax { get; set; }
    [Precision(10, 2)] public decimal Total { get; set; }
    [MaxLength(40)] public string CouponCode { get; set; } = "";
    [MaxLength(30)] public string Status { get; set; } = "Pending";
    [MaxLength(100)] public string Carrier { get; set; } = "";
    [MaxLength(100)] public string TrackingNumber { get; set; } = "";
    [MaxLength(40)] public string Phone { get; set; } = "";
    [MaxLength(80)] public string Country { get; set; } = "";
    [MaxLength(1000)] public string CustomerNote { get; set; } = "";
    [MaxLength(1000)] public string AdminNote { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [MaxLength(200)] public string CartKey { get; set; } = "";
    public List<OrderItem> Items { get; set; } = new();
    public List<OrderEvent> Events { get; set; } = new();
    public List<ReturnRequest> Returns { get; set; } = new();
}

public class OrderEvent
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order? Order { get; set; }
    [MaxLength(30)] public string Status { get; set; } = "";
    [MaxLength(300)] public string Note { get; set; } = "";
    [MaxLength(200)] public string Actor { get; set; } = "system";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class ReturnRequest
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order? Order { get; set; }
    [MaxLength(200)] public string Email { get; set; } = "";
    [MaxLength(30)] public string Status { get; set; } = "Requested";
    [MaxLength(1000)] public string Reason { get; set; } = "";
    [MaxLength(1000)] public string AdminNote { get; set; } = "";
    [Precision(10, 2)] public decimal RefundAmount { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<ReturnItem> Items { get; set; } = new();
}

public class ReturnItem
{
    public int Id { get; set; }
    public int ReturnRequestId { get; set; }
    public ReturnRequest? ReturnRequest { get; set; }
    public int OrderItemId { get; set; }
    public int ProductId { get; set; }
    [MaxLength(160)] public string ProductName { get; set; } = "";
    [Precision(10, 2)] public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
}

public class Address
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    [MaxLength(60)] public string Label { get; set; } = "";
    [MaxLength(160)] public string Recipient { get; set; } = "";
    [MaxLength(40)] public string Phone { get; set; } = "";
    [MaxLength(300)] public string Line1 { get; set; } = "";
    [MaxLength(100)] public string City { get; set; } = "";
    [MaxLength(20)] public string Zip { get; set; } = "";
    [MaxLength(80)] public string Country { get; set; } = "";
    public bool IsDefault { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class StockNotification
{
    public int Id { get; set; }
    public int ProductId { get; set; }
    public Product? Product { get; set; }
    [MaxLength(200)] public string Email { get; set; } = "";
    public DateTime? NotifiedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class ContactMessage
{
    public int Id { get; set; }
    [MaxLength(160)] public string Name { get; set; } = "";
    [MaxLength(200)] public string Email { get; set; } = "";
    [MaxLength(200)] public string Subject { get; set; } = "";
    [MaxLength(4000)] public string Body { get; set; } = "";
    [MaxLength(4000)] public string Reply { get; set; } = "";
    public DateTime? RepliedAt { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class OrderItem
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public int ProductId { get; set; }
    [MaxLength(160)] public string ProductName { get; set; } = "";
    [MaxLength(300)] public string Image { get; set; } = "";
    [Precision(10, 2)] public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
}

public class LoginSession
{
    [Key] [MaxLength(100)] public string Token { get; set; } = "";
    public int UserId { get; set; }
    public User? User { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class PasswordResetToken
{
    public int Id { get; set; }
    public int UserId { get; set; }
    [MaxLength(64)] public string TokenHash { get; set; } = "";
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class SiteSettings
{
    public int Id { get; set; } = 1;
    [MaxLength(100)] public string Brand { get; set; } = "Stuffsus";
    [MaxLength(120)] public string Tagline { get; set; } = "Give All You Need";
    [MaxLength(80)] public string HeaderWord { get; set; } = "Shop";
    [MaxLength(160)] public string CtaHeading { get; set; } = "Ready to Get Our New Stuff?";
    [MaxLength(160)] public string CtaTitle { get; set; } = "Stuffsus for Homes and Needs";
    public string CtaText { get; set; } = "We'll listen to your needs and help you find the perfect products for your home and lifestyle.";
    [MaxLength(200)] public string FooterCopyright { get; set; } = "Copyright © 2026 Stuffsus. All Rights Reserved";
    [MaxLength(200)] public string ContactEmail { get; set; } = "hello@example.com";
    [MaxLength(100)] public string SupportText { get; set; } = "Free shipping over $50 · 12 month warranty";
    [Precision(10, 2)] public decimal FreeShippingThreshold { get; set; } = 50m;
    [Precision(10, 2)] public decimal ShippingFee { get; set; } = 5.99m;
    [Precision(5, 4)] public decimal TaxRate { get; set; } = 0m;
    [MaxLength(600)] public string CurrencyRates { get; set; } =
        "{\"USD\":1,\"EUR\":0.92,\"GBP\":0.79,\"JPY\":149,\"CAD\":1.36,\"AUD\":1.52}";
}

public class WishlistItem
{
    public int Id { get; set; }
    [MaxLength(200)] public string Key { get; set; } = "";
    public int ProductId { get; set; }
    public Product? Product { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Coupon
{
    public int Id { get; set; }
    [MaxLength(40)] public string Code { get; set; } = "";
    [Precision(5, 4)] public decimal Percent { get; set; }
    [Precision(10, 2)] public decimal Amount { get; set; }
    [Precision(10, 2)] public decimal MinSubtotal { get; set; }
    public bool FreeShipping { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsActive { get; set; } = true;
    public int MaxUses { get; set; }
    public int UsedCount { get; set; }
}

public class NewsletterSubscriber
{
    public int Id { get; set; }
    [MaxLength(200)] public string Email { get; set; } = "";
    [MaxLength(64)] public string Token { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class AuditLog
{
    public int Id { get; set; }
    [MaxLength(200)] public string Actor { get; set; } = "system";
    [MaxLength(60)] public string Action { get; set; } = "";
    [MaxLength(60)] public string Entity { get; set; } = "";
    [MaxLength(80)] public string EntityId { get; set; } = "";
    [MaxLength(500)] public string Details { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Review
{
    public int Id { get; set; }
    public int ProductId { get; set; }
    public Product? Product { get; set; }
    public int? UserId { get; set; }
    public User? User { get; set; }
    [MaxLength(120)] public string AuthorName { get; set; } = "";
    [MaxLength(160)] public string Title { get; set; } = "";
    [MaxLength(2000)] public string Body { get; set; } = "";
    public int Rating { get; set; } = 5;
    public bool IsApproved { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ModeratedAt { get; set; }
}

// ── API DTOs ─────────────────────────────────────────────────────────────────

public record ProductDto(
    int Id, string Name, string Description, decimal Price, decimal? OldPrice,
    string Image, int CategoryId, string Category, double Rating, int ReviewCount,
    int Stock, bool Featured, bool IsActive, string Slug);

public record CategoryDto(int Id, string Name, string Icon, int ProductCount, string Image);

public record CartItemDto(int ProductId, string Name, decimal Price, string Image, int Quantity, decimal Subtotal);

public record CartDto(List<CartItemDto> Items, int Count, decimal Total);

public record UserDto(int Id, string Name, string Email, string Role, bool IsActive, DateTime CreatedAt, bool EmailVerified);

public record OrderItemDto(
    int Id, int ProductId, string ProductName, string Image, decimal UnitPrice, int Quantity);

public record OrderDto(
    int Id, string Number, string CustomerName, string Email, string Address,
    string City, string Zip, string PaymentMethod, decimal Subtotal, decimal Discount,
    decimal Shipping, decimal Tax, decimal Total, string CouponCode, string Status,
    string Carrier, string TrackingNumber, string Phone, string Country,
    string CustomerNote, string AdminNote, DateTime CreatedAt,
    List<OrderItemDto> Items, List<OrderEventDto> Events, List<ReturnDto> Returns);

public record OrderEventDto(int Id, string Status, string Note, string Actor, DateTime CreatedAt);

public record ReturnItemDto(
    int Id, int OrderItemId, int ProductId, string ProductName,
    decimal UnitPrice, int Quantity, decimal Subtotal);

public record ReturnDto(
    int Id, int OrderId, string OrderNumber, string CustomerName, string Email,
    string Status, string Reason, string AdminNote, decimal RefundAmount,
    DateTime CreatedAt, DateTime UpdatedAt, List<ReturnItemDto> Items);

public record AdminReturnDto(
    int Id, int OrderId, string OrderNumber, string CustomerName, string Email,
    string Status, string Reason, string AdminNote, decimal RefundAmount,
    string OrderStatus, DateTime CreatedAt, DateTime UpdatedAt, List<ReturnItemDto> Items);

public record AddressDto(
    int Id, string Label, string Recipient, string Phone, string Line1,
    string City, string Zip, string Country, bool IsDefault);

public record StockAlertDto(
    int Id, int ProductId, string ProductName, string Email,
    DateTime CreatedAt, DateTime? NotifiedAt);

public record ContactMessageDto(
    int Id, string Name, string Email, string Subject, string Body,
    string Reply, DateTime? RepliedAt, bool IsRead, DateTime CreatedAt);

public record ProductSuggestionDto(
    int Id, string Name, string Slug, string Image, decimal Price, string Category);

public record SiteDto(
    string Brand, string Tagline, string HeaderWord, string CtaHeading,
    string CtaTitle, string CtaText, string FooterCopyright, string ContactEmail, string SupportText,
    decimal FreeShippingThreshold, decimal ShippingFee, decimal TaxRate,
    Dictionary<string, decimal> Rates);

public record CouponDto(
    int Id, string Code, decimal Percent, decimal Amount, decimal MinSubtotal,
    bool FreeShipping, DateTime? ExpiresAt, bool IsActive, int MaxUses, int UsedCount);

public record QuoteDto(
    decimal Subtotal, decimal Discount, decimal Shipping, decimal Tax,
    decimal Total, string? CouponCode, string? CouponError);

public record AuditDto(
    int Id, string Actor, string Action, string Entity, string EntityId,
    string Details, DateTime CreatedAt);

public record ReviewDto(
    int Id, int ProductId, string AuthorName, int Rating, string Title, string Body,
    bool IsApproved, DateTime CreatedAt, bool IsMine);

public record ReviewSummary(double Average, int Count, int WrittenCount, int[] Distribution);

public record ProductReviewsDto(ReviewSummary Summary, List<ReviewDto> Items, ReviewDto? Mine);

public record AdminReviewDto(
    int Id, int ProductId, string ProductName, string AuthorName, string? AuthorEmail,
    int Rating, string Title, string Body, bool IsApproved, DateTime CreatedAt, DateTime? ModeratedAt);

public record AuthResult(string Token, UserDto User);

public record PagedProducts(List<ProductDto> Items, int Page, int PageSize, int Total, int TotalPages);

// ── Request bodies ───────────────────────────────────────────────────────────

public class RegisterRequest
{
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Password { get; set; }
}

public class LoginRequest
{
    public string? Email { get; set; }
    public string? Password { get; set; }
}

public class ProfileRequest
{
    public string? Name { get; set; }
    public string? Email { get; set; }
}

public class ForgotPasswordRequest
{
    public string? Email { get; set; }
}

public class ResetPasswordRequest
{
    public string? Token { get; set; }
    public string? Password { get; set; }
}

public class CartRequest
{
    public int ProductId { get; set; }
    public int Quantity { get; set; } = 1;
}

public class CheckoutRequest
{
    public string? CustomerName { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? Zip { get; set; }
    public string? Phone { get; set; }
    public string? Country { get; set; }
    public string? PaymentMethod { get; set; }
    public string? CouponCode { get; set; }
    public string? Note { get; set; }
}

public class ProductRequest
{
    public string? Name { get; set; }
    public string? Description { get; set; }
    public decimal Price { get; set; }
    public decimal? OldPrice { get; set; }
    public string? Image { get; set; }
    public int CategoryId { get; set; }
    public double Rating { get; set; } = 4.5;
    public int ReviewCount { get; set; }
    public int Stock { get; set; }
    public bool IsActive { get; set; } = true;
    public bool Featured { get; set; }
}

public class StockRequest { public int Stock { get; set; } }

public class BulkDeleteRequest { public int[]? Ids { get; set; } }

public class BulkStatusRequest
{
    public int[]? Ids { get; set; }
    public string? Status { get; set; }
}

public class CategoryRequest
{
    public string? Name { get; set; }
    public string? Icon { get; set; }
    public string? Image { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class RoleRequest { public string? Role { get; set; } }

public class StatusRequest { public string? Status { get; set; } }

public class TrackingRequest
{
    public string? Carrier { get; set; }
    public string? TrackingNumber { get; set; }
}

public class OrderNotesRequest
{
    public string? AdminNote { get; set; }
}

public class AddressRequest
{
    public string? Label { get; set; }
    public string? Recipient { get; set; }
    public string? Phone { get; set; }
    public string? Line1 { get; set; }
    public string? City { get; set; }
    public string? Zip { get; set; }
    public string? Country { get; set; }
    public bool IsDefault { get; set; }
}

public class StockNotifyRequest { public string? Email { get; set; } }

public class ContactRequest
{
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Subject { get; set; }
    public string? Body { get; set; }
    public string? Website { get; set; } // honeypot
}

public class DeleteAccountRequest { public string? Password { get; set; } }

public class ChangePasswordRequest
{
    public string? CurrentPassword { get; set; }
    public string? NewPassword { get; set; }
}

public class MessageReplyRequest { public string? Body { get; set; } }

public class CampaignRequest
{
    public string? Subject { get; set; }
    public string? Body { get; set; }
}

public class MessageReadRequest { public bool? IsRead { get; set; } }

public class SiteRequest
{
    public string? Brand { get; set; }
    public string? Tagline { get; set; }
    public string? HeaderWord { get; set; }
    public string? CtaHeading { get; set; }
    public string? CtaTitle { get; set; }
    public string? CtaText { get; set; }
    public string? FooterCopyright { get; set; }
    public string? ContactEmail { get; set; }
    public string? SupportText { get; set; }
    public decimal? FreeShippingThreshold { get; set; }
    public decimal? ShippingFee { get; set; }
    public decimal? TaxRate { get; set; }
    public Dictionary<string, decimal>? Rates { get; set; }
}

public class CouponRequest
{
    public string? Code { get; set; }
    public decimal Percent { get; set; }
    public decimal Amount { get; set; }
    public decimal MinSubtotal { get; set; }
    public bool FreeShipping { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsActive { get; set; } = true;
    public int MaxUses { get; set; }
}

public class NewsletterRequest { public string? Email { get; set; } }
public class VerifyEmailRequest { public string? Token { get; set; } }

public class ReviewRequest
{
    public int Rating { get; set; }
    public string? Title { get; set; }
    public string? Body { get; set; }
}

public class ReviewModerationRequest { public bool? IsApproved { get; set; } }

public class ReviewBulkRequest
{
    public int[]? Ids { get; set; }
    public bool IsApproved { get; set; }
}

public class ReturnItemRequest
{
    public int OrderItemId { get; set; }
    public int Quantity { get; set; }
}

public class CreateReturnRequest
{
    public string? Reason { get; set; }
    public List<ReturnItemRequest>? Items { get; set; }
}

public class ReturnUpdateRequest
{
    public string? Status { get; set; }
    public string? AdminNote { get; set; }
}

public class OrderLookupRequest
{
    public string? Number { get; set; }
    public string? Email { get; set; }
}

public class PublicReturnRequest
{
    public string? Number { get; set; }
    public string? Email { get; set; }
    public string? Reason { get; set; }
    public List<ReturnItemRequest>? Items { get; set; }
}

public class ApiError
{
    public string Error { get; set; } = "";
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Detail { get; set; }
}
