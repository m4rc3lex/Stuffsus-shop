using System.Globalization;
using System.Net;
using System.Text;

namespace Stuffsus.Api.Services;

/// <summary>Printable invoice/packing slip shared by the storefront and admin.</summary>
public static class InvoiceTemplate
{
    public static string Html(Order order, string origin)
    {
        var sb = new StringBuilder();
        sb.Append("""
            <!DOCTYPE html>
            <html lang="es">
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Factura __NUMBER__ — Stuffsus</title>
            <style>
              :root { color-scheme: light; }
              * { box-sizing: border-box; }
              body { margin: 0; padding: 32px; font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; background: #f4f4f4; }
              .sheet { max-width: 780px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 42px 46px; box-shadow: 0 18px 60px rgba(0,0,0,.08); }
              header { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; border-bottom: 2px solid #1a1a1a; padding-bottom: 20px; }
              h1 { margin: 0; font-size: 28px; letter-spacing: -.02em; }
              .muted { color: #666; font-size: 13px; line-height: 1.5; }
              .right { text-align: right; }
              h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: #666; margin: 26px 0 8px; }
              table { width: 100%; border-collapse: collapse; margin-top: 8px; }
              th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #666; border-bottom: 1px solid #ddd; padding: 8px 6px; }
              td { padding: 10px 6px; border-bottom: 1px solid #eee; font-size: 14px; vertical-align: top; }
              th.num, td.num { text-align: right; }
              .totals { margin-left: auto; width: 280px; margin-top: 18px; }
              .totals td { border: none; padding: 5px 0; }
              .totals tr.total td { border-top: 2px solid #1a1a1a; padding-top: 10px; font-size: 18px; font-weight: 700; }
              .boxes { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
              .note { margin-top: 24px; padding: 14px 16px; border-radius: 10px; background: #f6f6f6; font-size: 13px; }
              .status { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #eee; font-size: 12px; font-weight: 700; }
              footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #eee; font-size: 12px; color: #777; }
              @media print {
                body { background: #fff; padding: 0; }
                .sheet { box-shadow: none; padding: 0; max-width: none; }
                .no-print { display: none; }
              }
            </style>
            </head>
            <body>
            <div class="sheet">
            """);
        sb.Append("<header><div><h1>Stuffsus</h1><div class=\"muted\">")
          .Append(WebUtility.HtmlEncode(origin))
          .Append("</div></div><div class=\"right\"><div class=\"muted\">Invoice</div><h1>")
          .Append(WebUtility.HtmlEncode(order.Number))
          .Append("</h1><div class=\"muted\">")
          .Append(order.CreatedAt.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture))
          .Append("</div><div class=\"status\">")
          .Append(WebUtility.HtmlEncode(order.Status))
          .Append("</div></div></header>");

        sb.Append("<div class=\"boxes\"><div><h2>Billed to</h2><div><strong>")
          .Append(WebUtility.HtmlEncode(order.CustomerName))
          .Append("</strong><div class=\"muted\">")
          .Append(WebUtility.HtmlEncode(order.Email));
        if (!string.IsNullOrWhiteSpace(order.Phone))
            sb.Append("<br>").Append(WebUtility.HtmlEncode(order.Phone));
        sb.Append("</div></div></div><div><h2>Ship to</h2><div class=\"muted\">")
          .Append(WebUtility.HtmlEncode(order.Address));
        if (!string.IsNullOrWhiteSpace(order.City))
            sb.Append(", ").Append(WebUtility.HtmlEncode(order.City));
        if (!string.IsNullOrWhiteSpace(order.Zip))
            sb.Append(' ').Append(WebUtility.HtmlEncode(order.Zip));
        if (!string.IsNullOrWhiteSpace(order.Country))
            sb.Append("<br>").Append(WebUtility.HtmlEncode(order.Country));
        sb.Append("</div></div></div>");

        sb.Append("<h2>Items</h2><table><thead><tr><th>Product</th><th class=\"num\">Qty</th>")
          .Append("<th class=\"num\">Unit price</th><th class=\"num\">Amount</th></tr></thead><tbody>");
        foreach (var item in order.Items.OrderBy(i => i.Id))
        {
            sb.Append("<tr><td>").Append(WebUtility.HtmlEncode(item.ProductName))
              .Append("</td><td class=\"num\">").Append(item.Quantity)
              .Append("</td><td class=\"num\">").Append(Money(item.UnitPrice))
              .Append("</td><td class=\"num\">").Append(Money(item.UnitPrice * item.Quantity))
              .Append("</td></tr>");
        }
        sb.Append("</tbody></table>");

        sb.Append("<table class=\"totals\"><tbody>")
          .Append("<tr><td>Subtotal</td><td class=\"num\">").Append(Money(order.Subtotal)).Append("</td></tr>");
        if (order.Discount > 0)
            sb.Append("<tr><td>Discount")
              .Append(string.IsNullOrWhiteSpace(order.CouponCode) ? "" : " (" + WebUtility.HtmlEncode(order.CouponCode) + ")")
              .Append("</td><td class=\"num\">−").Append(Money(order.Discount)).Append("</td></tr>");
        sb.Append("<tr><td>Shipping</td><td class=\"num\">")
          .Append(order.Shipping > 0 ? Money(order.Shipping) : "Free")
          .Append("</td></tr><tr><td>Tax</td><td class=\"num\">").Append(Money(order.Tax))
          .Append("</td></tr><tr><td>Payment method</td><td class=\"num\">")
          .Append(WebUtility.HtmlEncode(order.PaymentMethod))
          .Append("</td></tr><tr class=\"total\"><td>Total</td><td class=\"num\">")
          .Append(Money(order.Total)).Append("</td></tr></tbody></table>");

        if (!string.IsNullOrWhiteSpace(order.TrackingNumber))
            sb.Append("<div class=\"note\"><strong>Tracking:</strong> ")
              .Append(WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(order.Carrier)
                  ? order.TrackingNumber : order.Carrier + " · " + order.TrackingNumber))
              .Append("</div>");
        if (!string.IsNullOrWhiteSpace(order.CustomerNote))
            sb.Append("<div class=\"note\"><strong>Customer note:</strong><br>")
              .Append(WebUtility.HtmlEncode(order.CustomerNote)).Append("</div>");

        sb.Append("<footer>Thank you for shopping at Stuffsus. This document is a summary of your order and is not a fiscal invoice.</footer>")
          .Append("</div></body></html>");
        return sb.ToString();
    }

    private static string Money(decimal value) =>
        "$" + value.ToString("0.00", CultureInfo.InvariantCulture);
}
