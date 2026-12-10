using System.Net;
using System.Net.Mail;
using System.Text;

namespace Stuffsus.Api.Services;

/// <summary>
/// Sends transactional email through SMTP. When SMTP is not configured (or
/// sending fails) the message is written to <c>data/outbox</c> so the flow can
/// still be inspected during local development and tests.
/// </summary>
public class EmailService
{
    private readonly string? _host;
    private readonly int _port;
    private readonly string? _user;
    private readonly string? _password;
    private readonly string _from;
    private readonly bool _ssl;
    private readonly string _outboxDir;
    private readonly ILogger<EmailService> _log;

    public EmailService(string dataDir, ILogger<EmailService> log)
    {
        _log = log;
        _outboxDir = Path.Combine(dataDir, "outbox");
        _host = Value("STUFFSUS_SMTP_HOST");
        _port = int.TryParse(Value("STUFFSUS_SMTP_PORT"), out var port) ? port : 587;
        _user = Value("STUFFSUS_SMTP_USER");
        _password = Value("STUFFSUS_SMTP_PASSWORD");
        _from = Value("STUFFSUS_SMTP_FROM") ?? _user ?? "no-reply@stuffsus.local";
        _ssl = !string.Equals(Value("STUFFSUS_SMTP_SECURE"), "false", StringComparison.OrdinalIgnoreCase);
    }

    public bool IsConfigured => !string.IsNullOrWhiteSpace(_host);

    public async Task SendAsync(string to, string subject, string html)
    {
        if (!IsConfigured)
        {
            WriteOutbox(to, subject, html, "SMTP not configured");
            return;
        }

        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_from),
                Subject = subject,
                Body = html,
                IsBodyHtml = true,
                SubjectEncoding = Encoding.UTF8,
                BodyEncoding = Encoding.UTF8,
                HeadersEncoding = Encoding.UTF8
            };
            message.To.Add(to);
            using var client = new SmtpClient(_host, _port) { EnableSsl = _ssl };
            if (!string.IsNullOrWhiteSpace(_user))
                client.Credentials = new NetworkCredential(_user, _password);
            await client.SendMailAsync(message);
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "No se pudo enviar el email «{Subject}» a {To}.", subject, to);
        }
    }

    private void WriteOutbox(string to, string subject, string html, string reason)
    {
        try
        {
            Directory.CreateDirectory(_outboxDir);
            var safeTo = new string(to.Select(c => char.IsLetterOrDigit(c) || c is '@' or '.' or '-' or '_' ? c : '_').ToArray());
            var name = $"{DateTime.UtcNow:yyyyMMdd-HHmmss-fff}-{safeTo}-{Guid.NewGuid():N}.txt";
            var body = new StringBuilder()
                .AppendLine("To: " + to)
                .AppendLine("From: " + _from)
                .AppendLine("Subject: " + subject)
                .AppendLine("Date: " + DateTime.UtcNow.ToString("u"))
                .AppendLine("X-Stuffsus-Outbox: " + reason)
                .AppendLine()
                .AppendLine(html)
                .ToString();
            File.WriteAllText(Path.Combine(_outboxDir, name), body, Encoding.UTF8);
            _log.LogInformation("Email guardado en outbox ({Reason}): {Subject} → {To}", reason, subject, to);
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "No se pudo guardar el email en outbox ({To}).", to);
        }
    }

    private static string? Value(string name)
    {
        var value = Environment.GetEnvironmentVariable(name)?.Trim();
        return string.IsNullOrWhiteSpace(value) ? null : value;
    }
}
