using Microsoft.AspNetCore.Mvc;

namespace UrbanKicksMac;

public class HomeController : Controller
{
    public IActionResult Index(string? brand, string? sort, string? q, bool all = false)
    {
        var query = ProductCatalog.GetAll();

        if (!string.IsNullOrWhiteSpace(brand))
        {
            query = query.Where(p => p.Brand == brand).ToList();
        }

        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            query = query
                .Where(p => p.Name.Contains(term, StringComparison.OrdinalIgnoreCase)
                         || p.Brand.Contains(term, StringComparison.OrdinalIgnoreCase))
                .ToList();
        }

        query = sort == "low"
            ? query.OrderBy(p => p.Price).ToList()
            : sort == "high"
                ? query.OrderByDescending(p => p.Price).ToList()
                : query.OrderBy(p => p.Id).ToList();

        ViewBag.Brand = brand;
        ViewBag.Sort = sort;
        ViewBag.Query = q?.Trim();
        ViewBag.ShowAll = all;
        return View(query);
    }

    public IActionResult Product(int id)
    {
        var product = ProductCatalog.GetById(id);
        if (product is null) return NotFound();

        ViewBag.CartError = TempData["CartError"] as string;
        ViewBag.Related = ProductCatalog.GetRelated(product, 4);
        return View(product);
    }

    public IActionResult About() => View();
    public IActionResult Shipping() => View();
    public IActionResult Privacy() => View();
    public IActionResult Error() => View();
}

public class CartController : Controller
{
    public IActionResult Index() => View(HttpContext.Session.GetCart());

    [HttpPost]
    public IActionResult Add(int id, string size)
    {
        if (string.IsNullOrWhiteSpace(size))
        {
            TempData["CartError"] = "Selecciona una talla antes de agregar al carrito.";
            return RedirectToAction("Product", "Home", new { id });
        }

        var product = ProductCatalog.GetById(id);
        if (product is null) return NotFound();

        var cart = HttpContext.Session.GetCart();
        var item = cart.FirstOrDefault(x => x.ProductId == id && x.Size == size);

        if (item is null)
        {
            cart.Add(new CartItem
            {
                ProductId = id,
                Name = product.Name,
                ImageUrl = product.ImageUrl,
                Size = size,
                UnitPrice = product.Price,
                Quantity = 1
            });
        }
        else
        {
            item.Quantity++;
        }

        HttpContext.Session.SaveCart(cart);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost]
    public IActionResult Remove(int id, string size)
    {
        var cart = HttpContext.Session.GetCart();
        cart.RemoveAll(x => x.ProductId == id && x.Size == size);
        HttpContext.Session.SaveCart(cart);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost]
    public IActionResult Update(int id, string size, int quantity)
    {
        var cart = HttpContext.Session.GetCart();
        var item = cart.FirstOrDefault(x => x.ProductId == id && x.Size == size);
        if (item is not null) item.Quantity = Math.Clamp(quantity, 1, 20);
        HttpContext.Session.SaveCart(cart);
        return RedirectToAction(nameof(Index));
    }
}

public class CheckoutController(
    IWhatsAppMessageBuilder whatsAppMessageBuilder,
    IWompiService wompi,
    Microsoft.Extensions.Options.IOptions<WhatsAppSettings> config) : Controller
{
    private const string PendingPaymentKey = "pending-payment";

    public IActionResult Index()
    {
        var cart = HttpContext.Session.GetCart();
        if (cart.Count == 0) return RedirectToAction("Index", "Cart");

        ViewBag.Cart = cart;
        ViewBag.WompiEnabled = wompi.IsConfigured;
        return View(new CheckoutViewModel { PaymentMethod = wompi.IsConfigured ? "Wompi" : "Nequi" });
    }

    [HttpPost]
    [ValidateAntiForgeryToken]
    public IActionResult Index(CheckoutViewModel model)
    {
        var cart = HttpContext.Session.GetCart();
        if (cart.Count == 0) return RedirectToAction("Index", "Cart");

        ViewBag.Cart = cart;
        ViewBag.WompiEnabled = wompi.IsConfigured;

        if (model.PaymentMethod == "Wompi" && !wompi.IsConfigured)
        {
            ModelState.AddModelError(nameof(model.PaymentMethod), "El pago en línea no está disponible en este momento. Elige otro método.");
        }

        if (!ModelState.IsValid)
        {
            return View(model);
        }

        if (model.PaymentMethod == "Wompi")
        {
            var pending = new PendingPayment
            {
                Reference = $"CS-{DateTime.UtcNow:yyyyMMddHHmmss}-{Random.Shared.Next(1000, 9999)}",
                AmountInCents = (long)(cart.Sum(x => x.Total) * 100),
                Customer = model
            };
            HttpContext.Session.SetString(PendingPaymentKey, System.Text.Json.JsonSerializer.Serialize(pending));

            var redirectUrl = Url.Action(nameof(Result), "Checkout", null, Request.Scheme)!;
            return Redirect(wompi.BuildCheckoutUrl(pending.Reference, pending.AmountInCents, redirectUrl));
        }

        var message = whatsAppMessageBuilder.Build(cart, model);
        var url = whatsAppMessageBuilder.BuildWhatsAppUrl(config.Value.PhoneNumber, message);

        if (string.IsNullOrWhiteSpace(url))
        {
            ModelState.AddModelError(string.Empty, "No se pudo generar el enlace de WhatsApp.");
            return View(model);
        }

        HttpContext.Session.Clear();
        model.WhatsAppUrl = url;
        return View("OpenWhatsApp", model);
    }

    // Wompi redirige aquí con ?id={transactionId}. El estado se verifica contra su API, nunca se confía en la URL.
    public async Task<IActionResult> Result(string? id)
    {
        if (string.IsNullOrWhiteSpace(id)) return RedirectToAction("Index", "Cart");

        var transaction = await wompi.GetTransactionAsync(id);
        var pendingJson = HttpContext.Session.GetString(PendingPaymentKey);
        var pending = pendingJson is null ? null : System.Text.Json.JsonSerializer.Deserialize<PendingPayment>(pendingJson);

        var result = new PaymentResultViewModel
        {
            Status = transaction?.Status ?? "UNKNOWN",
            Reference = transaction?.Reference ?? pending?.Reference ?? string.Empty,
            TransactionId = id
        };

        var matchesOrder = transaction is not null && pending is not null
            && transaction.Reference == pending.Reference
            && transaction.AmountInCents == pending.AmountInCents
            && transaction.Currency == "COP";

        if (transaction?.Status == "APPROVED" && matchesOrder)
        {
            var cart = HttpContext.Session.GetCart();
            pending!.Customer.PaymentMethod = $"Wompi ({transaction.PaymentMethodType})";
            var message = whatsAppMessageBuilder.Build(cart, pending.Customer,
                $"PAGADO EN LÍNEA - Ref. {transaction.Reference} / Transacción {transaction.Id}");
            result.WhatsAppUrl = whatsAppMessageBuilder.BuildWhatsAppUrl(config.Value.PhoneNumber, message);
            result.Total = cart.Sum(x => x.Total);
            HttpContext.Session.Clear();
        }

        return View(result);
    }
}
