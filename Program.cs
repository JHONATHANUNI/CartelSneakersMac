using Microsoft.AspNetCore.HttpOverrides;
using UrbanKicksMac;

var builder = WebApplication.CreateBuilder(args);

// Render, Railway, Koyeb, etc. indican el puerto con la variable PORT.
var port = Environment.GetEnvironmentVariable("PORT");
if (!string.IsNullOrWhiteSpace(port))
{
    builder.WebHost.UseUrls($"http://+:{port}");
}

builder.Configuration.AddEnvironmentVariables();
builder.Services.Configure<WhatsAppSettings>(builder.Configuration.GetSection("WhatsAppSettings"));
builder.Services.Configure<WompiSettings>(builder.Configuration.GetSection("WompiSettings"));
builder.Services.AddSingleton<IWhatsAppMessageBuilder, WhatsAppMessageBuilder>();
builder.Services.AddHttpClient<IWompiService, WompiService>(client => client.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddControllersWithViews();
builder.Services.AddDistributedMemoryCache();
builder.Services.AddSession(options =>
{
    options.IdleTimeout = TimeSpan.FromHours(2);
    options.Cookie.HttpOnly = true;
    options.Cookie.IsEssential = true;
});

// El hosting termina HTTPS en su proxy; esto permite generar URLs https (p. ej. el regreso desde Wompi).
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
});

var app = builder.Build();

app.UseForwardedHeaders();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
}

app.UseStaticFiles();
app.UseRouting();
app.UseSession();
app.MapControllerRoute(name: "default", pattern: "{controller=Home}/{action=Index}/{id?}");
app.Run();
