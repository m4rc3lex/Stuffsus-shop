using System.Globalization;
using System.Net;
using System.Text;

namespace Stuffsus.Api.Services;

/// <summary>HTML templates for the transactional emails.</summary>
public static class EmailTemplates
{
    public static (string Subject, string Html) PasswordReset(string name, string url) =>
        ("Restablece tu contraseña — Stuffsus", Layout(
            "Restablece tu contraseña",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(name)},</p>
             <p style="margin:0 0 14px">Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en Stuffsus. El enlace caduca en <strong>60 minutos</strong> y solo puede usarse una vez.</p>
             <p style="margin:26px 0"><a href="{Encode(url)}" style="{Button}">Elegir nueva contraseña</a></p>
             <p style="margin:0 0 14px;font-size:13px;color:#777">Si el botón no funciona, copia este enlace en tu navegador:<br><span style="word-break:break-all">{Encode(url)}</span></p>
             <p style="margin:18px 0 0;font-size:13px;color:#777">Si no has solicitado este cambio, puedes ignorar el mensaje: tu contraseña seguirá siendo la misma.</p>
             """));

    public static (string Subject, string Html) OrderConfirmation(Order order, string origin) =>
        ($"Pedido {order.Number} confirmado — Stuffsus", Layout(
            "Gracias por tu pedido",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">Hemos recibido tu pedido <strong>{Encode(order.Number)}</strong>. Te avisaremos cuando salga del almacén.</p>
             {ItemsTable(order)}
             {TotalsTable(order)}
             <p style="margin:18px 0 0">Entrega:<br>{Encode(order.Address)}{(string.IsNullOrWhiteSpace(order.City) ? "" : ", " + Encode(order.City))}{(string.IsNullOrWhiteSpace(order.Zip) ? "" : " " + Encode(order.Zip))}{(string.IsNullOrWhiteSpace(order.Country) ? "" : "<br>" + Encode(order.Country))}{(string.IsNullOrWhiteSpace(order.Phone) ? "" : "<br>" + Encode(order.Phone))}</p>
             {(string.IsNullOrWhiteSpace(order.CustomerNote) ? "" : $"<p style=\"margin:18px 0 0;padding:12px 16px;border-radius:10px;background:#f6f6f6\">Nota: {Encode(order.CustomerNote)}</p>")}
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/#account" style="{Button}">Ver mis pedidos</a></p>
             <p style="margin:12px 0 0;font-size:13px;color:#777">¿No tienes cuenta? Sigue tu pedido con el número y tu email en <a href="{Encode(origin)}/track.html?number={Encode(Uri.EscapeDataString(order.Number))}">la página de seguimiento</a>.</p>
             """));

    public static (string Subject, string Html) OrderShipped(Order order, string origin) =>
        ($"Tu pedido {order.Number} está en camino — Stuffsus", Layout(
            "Tu pedido está en camino",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">El pedido <strong>{Encode(order.Number)}</strong> ya ha salido del almacén y está de camino a tu dirección de entrega.</p>
             {TrackingBlock(order)}
             {ItemsTable(order)}
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/track.html?number={Encode(Uri.EscapeDataString(order.Number))}" style="{Button}">Seguir mi pedido</a></p>
             <p style="margin:12px 0 0;font-size:13px;color:#777">También puedes verlo desde <a href="{Encode(origin)}/#account">tu cuenta</a>.</p>
             """));

    public static (string Subject, string Html) OrderCancelled(Order order, string origin) =>
        ($"Pedido {order.Number} cancelado — Stuffsus", Layout(
            "Tu pedido se ha cancelado",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">El pedido <strong>{Encode(order.Number)}</strong> se ha cancelado correctamente. Si el pago ya se había realizado, el reembolso se tramitará por el método original.</p>
             {ItemsTable(order)}
             <p style="margin:0 0 14px">¿Ha sido un error? Puedes volver a realizar el pedido cuando quieras.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}" style="{Button}">Volver a la tienda</a></p>
             """));

    public static (string Subject, string Html) OrderDelivered(Order order, string origin) =>
        ($"Pedido {order.Number} entregado — Stuffsus", Layout(
            "Tu pedido ha llegado",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">El pedido <strong>{Encode(order.Number)}</strong> se ha entregado. Esperamos que todo haya llegado en perfectas condiciones.</p>
             {TrackingBlock(order)}
             {ItemsTable(order)}
             <p style="margin:0 0 14px">¿Qué te han parecido los productos? Tu reseña ayuda a otros clientes a decidir. Abre la ficha de cada producto y cuéntanos tu experiencia.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/#account" style="{Button}">Valorar mis productos</a></p>
             <p style="margin:12px 0 0;font-size:13px;color:#777">¿Necesitas devolver algo? Tienes 30 días desde la entrega y puedes solicitarlo desde <a href="{Encode(origin)}/track.html?number={Encode(Uri.EscapeDataString(order.Number))}">el seguimiento del pedido</a>.</p>
             """));

    public static (string Subject, string Html) ReturnRequested(ReturnRequest ret, Order order, string origin) =>
        ($"Devolución solicitada para el pedido {order.Number} — Stuffsus", Layout(
            "Hemos recibido tu solicitud",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">Hemos recibido tu solicitud de devolución del pedido <strong>{Encode(order.Number)}</strong>. La revisaremos y te responderemos por email.</p>
             {ReturnItemsTable(ret)}
             <p style="margin:0 0 14px"><strong>Motivo:</strong> {Encode(ret.Reason)}</p>
             <p style="margin:0 0 14px">Importe estimado del reembolso: <strong>{Money(ret.RefundAmount)}</strong>.</p>
             <p style="margin:0 0 14px;font-size:13px;color:#777">Conserva el producto y su embalaje original hasta que te indiquemos cómo enviarlo.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/track.html?number={Encode(Uri.EscapeDataString(order.Number))}" style="{Button}">Seguir mi devolución</a></p>
             """));

    public static (string Subject, string Html) ReturnNotification(ReturnRequest ret, Order order, string origin) =>
        ($"Nueva devolución {order.Number} — Stuffsus", Layout(
            "Nueva solicitud de devolución",
            $"""
             <p style="margin:0 0 14px"><strong>{Encode(order.CustomerName)}</strong> &lt;{Encode(order.Email)}&gt; ha solicitado devolver productos del pedido <strong>{Encode(order.Number)}</strong>.</p>
             {ReturnItemsTable(ret)}
             <p style="margin:0 0 14px"><strong>Motivo:</strong> {Encode(ret.Reason)}</p>
             <p style="margin:0 0 14px">Importe estimado: <strong>{Money(ret.RefundAmount)}</strong>.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/admin.html" style="{Button}">Abrir el panel</a></p>
             """));

    public static (string Subject, string Html) ReturnApproved(ReturnRequest ret, Order order, string origin) =>
        ($"Devolución aprobada para el pedido {order.Number} — Stuffsus", Layout(
            "Devolución aprobada",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">Hemos aprobado la devolución del pedido <strong>{Encode(order.Number)}</strong>.</p>
             {ReturnItemsTable(ret)}
             <p style="margin:0 0 14px;padding:12px 16px;border-radius:10px;background:#f6f6f6">Escríbenos a <a href="mailto:hello@example.com">hello@example.com</a> para recibir la dirección de devolución. Incluye el número de pedido en el paquete.</p>
             <p style="margin:0 0 14px">Cuando recibamos el artículo y comprobemos su estado, emitiremos el reembolso de <strong>{Money(ret.RefundAmount)}</strong> por el método de pago original.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/track.html?number={Encode(Uri.EscapeDataString(order.Number))}" style="{Button}">Ver el pedido</a></p>
             """));

    public static (string Subject, string Html) ReturnRejected(ReturnRequest ret, Order order, string origin) =>
        ($"Devolución del pedido {order.Number} — Stuffsus", Layout(
            "Tu devolución no ha sido aprobada",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">Hemos revisado la solicitud de devolución del pedido <strong>{Encode(order.Number)}</strong> y no podemos aprobarla con la información disponible.</p>
             {ReturnItemsTable(ret)}
             {(string.IsNullOrWhiteSpace(ret.AdminNote) ? "" : $"<p style=\"margin:0 0 14px\"><strong>Nota:</strong> {Encode(ret.AdminNote)}</p>")}
             <p style="margin:0 0 14px">Si crees que se trata de un error o el producto llegó dañado, responde a este email con fotos y revisaremos el caso.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}/contact.html" style="{Button}">Contactar con soporte</a></p>
             """));

    public static (string Subject, string Html) ReturnRefunded(ReturnRequest ret, Order order, string origin) =>
        ($"Reembolso emitido para el pedido {order.Number} — Stuffsus", Layout(
            "Reembolso emitido",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(order.CustomerName)},</p>
             <p style="margin:0 0 18px">Hemos completado la devolución del pedido <strong>{Encode(order.Number)}</strong> y emitido un reembolso de <strong>{Money(ret.RefundAmount)}</strong> por el método de pago original.</p>
             {ReturnItemsTable(ret)}
             <p style="margin:0 0 14px;font-size:13px;color:#777">El abono puede tardar entre 5 y 10 días hábiles en aparecer en tu cuenta, según tu banco.</p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}" style="{Button}">Volver a la tienda</a></p>
             """));

    public static (string Subject, string Html) Welcome(string name, string origin, string? verifyUrl = null) =>
        ("Tu cuenta de Stuffsus está lista", Layout(
            "¡Bienvenido a Stuffsus!",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(name)},</p>
             <p style="margin:0 0 18px">Tu cuenta se ha creado correctamente. Ya puedes guardar favoritos, seguir tus pedidos y escribir reseñas de los productos que compres.</p>
             {(string.IsNullOrEmpty(verifyUrl) ? "" : $"""
             <p style="margin:0 0 18px">Confirma que este email es tuyo para proteger tu cuenta:</p>
             <p style="margin:22px 0"><a href="{Encode(verifyUrl)}" style="{Button}">Verificar mi email</a></p>
             """)}
             <p style="margin:22px 0"><a href="{Encode(origin)}" style="{Button}">Empezar a comprar</a></p>
             <p style="margin:18px 0 0;font-size:13px;color:#777">Si no has creado esta cuenta, puedes ignorar este mensaje.</p>
             """));

    public static (string Subject, string Html) VerifyEmail(string name, string verifyUrl) =>
        ("Verifica tu email — Stuffsus", Layout(
            "Confirma tu email",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(name)},</p>
             <p style="margin:0 0 18px">Pulsa el botón para confirmar tu dirección de email. El enlace caduca en 3 días.</p>
             <p style="margin:22px 0"><a href="{Encode(verifyUrl)}" style="{Button}">Verificar mi email</a></p>
             <p style="margin:18px 0 0;font-size:13px;color:#777">Si no has solicitado este mensaje, puedes ignorarlo.</p>
             """));

    public static (string Subject, string Html) BackInStock(Product product, string origin) =>
        ($"{product.Name} vuelve a estar disponible — Stuffsus", Layout(
            "¡Ya está disponible!",
            $"""
             <p style="margin:0 0 14px">Hola,</p>
             <p style="margin:0 0 18px">El producto <strong>{Encode(product.Name)}</strong> vuelve a tener stock. Date prisa: las unidades disponibles pueden agotarse rápido.</p>
             <p style="margin:22px 0"><a href="{Encode(origin)}/?product={Encode(product.Slug)}" style="{Button}">Ver producto</a></p>
             """));

    public static (string Subject, string Html) ContactNotification(ContactMessage message) =>
        ($"Nuevo mensaje de {message.Name}: {message.Subject}", Layout(
            "Nuevo mensaje de contacto",
            $"""
             <p style="margin:0 0 14px"><strong>{Encode(message.Name)}</strong> &lt;{Encode(message.Email)}&gt; ha escrito desde el formulario de contacto.</p>
             <p style="margin:0 0 14px"><strong>Asunto:</strong> {Encode(message.Subject)}</p>
             <p style="margin:0 0 14px;white-space:pre-wrap">{Encode(message.Body)}</p>
             """));

    public static (string Subject, string Html) ContactReply(ContactMessage message, string reply, string origin) =>
        ($"Re: {message.Subject} — Stuffsus", Layout(
            "Respuesta de Stuffsus",
            $"""
             <p style="margin:0 0 14px">Hola {Encode(message.Name)},</p>
             <p style="margin:0 0 14px">Gracias por escribirnos. Esta es nuestra respuesta:</p>
             <p style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:#f6f6f6;white-space:pre-wrap">{Encode(reply)}</p>
             <p style="margin:0 0 14px;font-size:13px;color:#777">Tu mensaje original:<br><span style="white-space:pre-wrap">{Encode(message.Body)}</span></p>
             <p style="margin:22px 0 0"><a href="{Encode(origin)}" style="{Button}">Visitar la tienda</a></p>
             """));

    public static (string Subject, string Html) NewsletterCampaign(
        string email, string subject, string message, string origin, string unsubscribeUrl) =>
        (subject, Layout(
            subject,
            $"""
             <p style="margin:0 0 14px">Hola,</p>
             <p style="margin:0 0 18px;white-space:pre-wrap">{Encode(message)}</p>
             <p style="margin:22px 0"><a href="{Encode(origin)}" style="{Button}">Visitar la tienda</a></p>
             <p style="margin:18px 0 0;font-size:13px;color:#777">Recibes este email porque te suscribiste a la newsletter de Stuffsus con {Encode(email)}. Puedes <a href="{Encode(unsubscribeUrl)}" style="color:#777">darte de baja aquí</a>.</p>
             """));

    public static (string Subject, string Html) NewsletterWelcome(string email, string origin, string unsubscribeUrl) =>
        ("Bienvenido a la newsletter de Stuffsus", Layout(
            "¡Bienvenido a Stuffsus!",
            $"""
             <p style="margin:0 0 14px">Hola,</p>
             <p style="margin:0 0 18px">Hemos suscrito <strong>{Encode(email)}</strong> a las novedades de Stuffsus. Recibirás ofertas, lanzamientos y recomendaciones de vez en cuando.</p>
             <p style="margin:22px 0"><a href="{Encode(origin)}" style="{Button}">Visitar la tienda</a></p>
             <p style="margin:18px 0 0;font-size:13px;color:#777">Si no has solicitado esta suscripción, puedes <a href="{Encode(unsubscribeUrl)}" style="color:#777">darte de baja aquí</a>.</p>
             """));

    private static string TrackingBlock(Order order) =>
        string.IsNullOrWhiteSpace(order.TrackingNumber)
            ? ""
            : $"""
               <p style="margin:0 0 16px;padding:12px 16px;border-radius:10px;background:#f6f6f6">Seguimiento{(string.IsNullOrWhiteSpace(order.Carrier) ? "" : " con " + Encode(order.Carrier))}: <strong>{Encode(order.TrackingNumber)}</strong></p>
               """;


    private const string Button =
        "display:inline-block;padding:12px 22px;border-radius:24px;background:#1a1a1a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px";

    private static string Layout(string heading, string content) =>
        $"""
         <!DOCTYPE html>
         <html lang="es"><body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
           <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:28px 12px">
             <tr><td align="center">
               <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;padding:34px 30px">
                 <tr><td>
                   <div style="font-size:20px;font-weight:800;letter-spacing:-.4px;margin-bottom:22px">Stuffsus</div>
                   <h1 style="font-size:22px;margin:0 0 18px">{Encode(heading)}</h1>
                   {content}
                   <hr style="border:none;border-top:1px solid #e6e6e6;margin:26px 0 14px">
                   <p style="margin:0;font-size:12px;color:#888">Stuffsus · Give All You Need<br>Este mensaje se ha enviado automáticamente, no respondas a él.</p>
                 </td></tr>
               </table>
             </td></tr>
           </table>
         </body></html>
         """;

    private static string ItemsTable(Order order)
    {
        var rows = new StringBuilder();
        foreach (var item in order.Items)
        {
            var line = item.UnitPrice * item.Quantity;
            rows.Append(
                $"<tr><td style=\"padding:7px 0;border-bottom:1px solid #eee\">{Encode(item.ProductName)} × {item.Quantity}</td>" +
                $"<td style=\"padding:7px 0;border-bottom:1px solid #eee;text-align:right\">{Money(line)}</td></tr>");
        }
        return $"<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"font-size:14px;margin:0 0 12px\">{rows}</table>";
    }

    private static string ReturnItemsTable(ReturnRequest ret)
    {
        var rows = new StringBuilder();
        foreach (var item in ret.Items)
        {
            var line = item.UnitPrice * item.Quantity;
            rows.Append(
                $"<tr><td style=\"padding:7px 0;border-bottom:1px solid #eee\">{Encode(item.ProductName)} × {item.Quantity}</td>" +
                $"<td style=\"padding:7px 0;border-bottom:1px solid #eee;text-align:right\">{Money(line)}</td></tr>");
        }
        return $"<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"font-size:14px;margin:0 0 12px\">{rows}</table>";
    }

    private static string TotalsTable(Order order)
    {
        var rows = new StringBuilder();
        void Row(string label, decimal value)
        {
            rows.Append($"<tr><td style=\"padding:3px 0;color:#555\">{Encode(label)}</td>" +
                        $"<td style=\"padding:3px 0;text-align:right\">{Money(value)}</td></tr>");
        }
        Row("Subtotal", order.Subtotal);
        if (order.Discount > 0) Row("Descuento", -order.Discount);
        Row("Envío", order.Shipping);
        if (order.Tax > 0) Row("Impuestos", order.Tax);
        rows.Append($"<tr><td style=\"padding:10px 0 0;font-weight:800\">Total</td>" +
                    $"<td style=\"padding:10px 0 0;text-align:right;font-weight:800\">{Money(order.Total)}</td></tr>");
        return $"<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"font-size:14px;margin:0 0 8px\">{rows}</table>";
    }

    private static string Money(decimal value) =>
        "$" + value.ToString("0.00", CultureInfo.InvariantCulture);

    private static string Encode(string value) => WebUtility.HtmlEncode(value);
}
