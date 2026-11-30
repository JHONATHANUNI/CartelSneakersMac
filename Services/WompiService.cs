using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace UrbanKicksMac;

public class WompiSettings
{
    public string PublicKey { get; set; } = string.Empty;
    public string IntegritySecret { get; set; } = string.Empty;

    public bool IsConfigured => !string.IsNullOrWhiteSpace(PublicKey) && !string.IsNullOrWhiteSpace(IntegritySecret);
    public bool IsSandbox => PublicKey.StartsWith("pub_test_", StringComparison.Ordinal);
    public string ApiBaseUrl => IsSandbox ? "https://sandbox.wompi.co/v1" : "https://production.wompi.co/v1";
}

public class WompiTransaction
{
    [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
    [JsonPropertyName("status")] public string Status { get; set; } = string.Empty;
    [JsonPropertyName("reference")] public string Reference { get; set; } = string.Empty;
    [JsonPropertyName("amount_in_cents")] public long AmountInCents { get; set; }
    [JsonPropertyName("currency")] public string Currency { get; set; } = string.Empty;
    [JsonPropertyName("payment_method_type")] public string PaymentMethodType { get; set; } = string.Empty;
}

public class PendingPayment
{
    public string Reference { get; set; } = string.Empty;
    public long AmountInCents { get; set; }
    public CheckoutViewModel Customer { get; set; } = new();
}

public interface IWompiService
{
    bool IsConfigured { get; }
    string BuildCheckoutUrl(string reference, long amountInCents, string redirectUrl);
    Task<WompiTransaction?> GetTransactionAsync(string transactionId);
}

public class WompiService(HttpClient http, IOptions<WompiSettings> options, ILogger<WompiService> logger) : IWompiService
{
    private const string CheckoutBaseUrl = "https://checkout.wompi.co/p/";
    private readonly WompiSettings settings = options.Value;

    public bool IsConfigured => settings.IsConfigured;

    public string BuildCheckoutUrl(string reference, long amountInCents, string redirectUrl)
    {
        const string currency = "COP";
        var parameters = new Dictionary<string, string>
        {
            ["public-key"] = settings.PublicKey,
            ["currency"] = currency,
            ["amount-in-cents"] = amountInCents.ToString(),
            ["reference"] = reference,
            ["signature:integrity"] = Sha256($"{reference}{amountInCents}{currency}{settings.IntegritySecret}"),
            ["redirect-url"] = redirectUrl
        };

        var query = string.Join("&", parameters.Select(p => $"{Uri.EscapeDataString(p.Key)}={Uri.EscapeDataString(p.Value)}"));
        return $"{CheckoutBaseUrl}?{query}";
    }

    public async Task<WompiTransaction?> GetTransactionAsync(string transactionId)
    {
        try
        {
            using var response = await http.GetAsync($"{settings.ApiBaseUrl}/transactions/{Uri.EscapeDataString(transactionId)}");
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("Wompi devolvió {Status} para la transacción {Id}", response.StatusCode, transactionId);
                return null;
            }

            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("data").Deserialize<WompiTransaction>();
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or KeyNotFoundException or TaskCanceledException)
        {
            logger.LogError(ex, "No se pudo consultar la transacción {Id} en Wompi", transactionId);
            return null;
        }
    }

    private static string Sha256(string value) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value))).ToLowerInvariant();
}
