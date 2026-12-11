using Microsoft.EntityFrameworkCore;
using Stuffsus.Api.Services;

namespace Stuffsus.Api.Data;

public static class Seeder
{
    // id|name|price|rating|reviews|category|image|stock|featured|description
    private static readonly string[] ProductRows =
    {
        "1|Amazon ECHO POP|29.90|5.0|1200|Home|img/product1.png|19|false|Smart speaker with Alexa built-in. Rich, full sound in a compact half-sphere design. Control your smart home, play music and set timers hands-free.",
        "2|GXALSSY X3|12.00|5.0|1200|Music|img/product2.png|26|false|True wireless earbuds with hybrid active noise cancellation. 30-hour total battery with charging case. IPX5 water resistance for workouts and commutes.",
        "3|Samsung VR7MD|29.90|4.4|1000|Home|img/product3.png|33|false|Robot vacuum with 2700Pa suction, LiDAR mapping and automatic carpet boost. Schedules cleaning routes and empties its own dustbin.",
        "4|Touch True X3|50.00|4.8|120|Music|img/product4.png|40|false|Premium true wireless earbuds with spatial audio, transparency mode and custom EQ via app. 3 ear tip sizes for a perfect comfortable seal.",
        "5|Meta Quest 3S Advanced|9.90|5.0|1300|Games|img/product5.png|47|false|Mixed reality headset with breakthrough Meta Reality technology. Play games, explore virtual worlds with crisp visuals and intuitive Touch controllers.",
        "6|IMOU Cruiser 2|34.10|4.8|2400|Security|img/product6.png|54|false|Outdoor WiFi security camera with 2K resolution, color night vision and built-in siren. AI-powered human detection reduces false alarms.",
        "7|USB C Fast Charger|19.90|4.6|890|Phone|img/product7.png|13|false|65W GaN USB-C fast charger for laptops, phones and tablets. Charges a MacBook from 0 to 50% in under 30 minutes. Travel-friendly compact design.",
        "8|Touch True|45.00|4.7|540|Music|img/product8.png|20|false|True wireless earbuds with touch controls and 6-hour playtime per charge. Compact charging case provides 3 extra charges. Crystal-clear call quality.",
        "9|Redroad R10|38.50|4.9|2100|Home|img/product9.png|27|false|Wireless sports earbuds with ear hooks for a secure fit during workouts. IPX7 waterproof, 8-hour playtime and fast 15-minute charge.",
        "10|Ring Light 12in|24.90|4.5|670|Other|img/product10.png|34|false|12-inch LED ring light with adjustable color temperature (3200K–5500K) and 10 brightness levels. Includes tripod stand and phone holder.",
        "11|Desk Organizer|15.00|4.3|310|Home|img/product11.png|41|false|Premium bamboo desk organizer with 5 compartments. Keeps your workspace tidy. Eco-friendly natural finish complements any office aesthetic.",
        "12|Wireless Charger|27.90|4.8|1800|Phone|img/product12.png|48|false|10W Qi wireless charger with fast charging for iPhone and Android. LED indicator shows status. Slim non-slip pad design.",
        "13|Keyboard Cover|8.50|4.6|420|Phone|img/product13.png|55|false|Ultra-thin silicone keyboard cover with dust and spill protection. Fits precisely without affecting typing feel. Washable and reusable.",
        "14|Noise Cancel Ear|59.90|5.0|3100|Music|img/product14.png|14|false|Over-ear headphones with industry-leading active noise cancellation. 30-hour battery, premium 40mm drivers and foldable travel design.",
        "15|LED Strip 5m|14.00|4.7|1500|Home|img/product15.png|21|false|Smart RGB LED strip 5 meters long with app control and music sync. 16 million colors, adhesive backing for under cabinets or desks.",
        "16|Cam Lens 0.6x|22.00|4.4|280|Phone|img/product1.png|28|false|Wide-angle clip-on lens for smartphones. 0.6x magnification expands field of view by 40%. Compatible with most phone models.",
        "17|Laptop Stand Pro|42.00|4.9|740|Other|img/product2.png|35|false|Ergonomic aluminum laptop stand with 6 adjustable height levels. Improves posture and reduces neck strain. Fits 10–17 inch laptops.",
        "18|Air Purifier Mini|89.00|4.6|195|Home|img/product3.png|42|false|Compact air purifier with HEPA filtration removing 99.97% of dust and allergens. Ultra-quiet operation perfect for bedrooms and home offices.",
        "19|Foldable Keyboard|35.00|4.5|560|Phone|img/product4.png|49|false|Ultra-slim foldable Bluetooth keyboard for iOS, Android and Windows. Full-size layout folds to pocket size. 90-day battery life.",
        "20|Security Lock 2x|18.90|4.3|430|Home|img/product5.png|56|false|Heavy-duty combination security lock with hardened steel shackle. 4-digit resettable code, corrosion-resistant for outdoor use.",
        "21|Car Phone Mount|11.50|4.7|2300|Phone|img/product6.png|15|false|Universal magnetic car mount with 360° rotation. Strong suction base holds on any dashboard. One-hand operation for safe driving.",
        "22|Portable SSD 1TB|79.00|4.9|3800|Other|img/product7.png|22|false|USB-C portable SSD with 1TB capacity and read speeds up to 1050 MB/s. Shock-resistant compact aluminum body fits in any pocket.",
        "23|Vinyl Turntable|120.00|4.8|620|Music|img/product8.png|29|false|Belt-drive vinyl turntable with built-in preamp and USB output for digitizing records. Includes Audio-Technica stylus.",
        "24|Smart Door Bell|64.90|4.6|870|Home|img/product9.png|36|false|WiFi video doorbell with 1080p HD camera, motion detection and two-way talk. See visitors from anywhere via smartphone app.",
        "25|Clip-on Mic|31.00|4.7|1100|Music|img/product10.png|43|false|Professional cardioid clip-on microphone for content creators. Clear capture with built-in noise reduction. Compatible with phones and cameras.",
        "26|Screen Protector|7.90|4.5|4200|Phone|img/product11.png|50|false|Tempered glass screen protector with 9H hardness rating. Oleophobic coating resists fingerprints. Precise cut for edge-to-edge coverage.",
        "27|RGB Mouse Pad XL|22.50|4.8|950|Other|img/product12.png|57|false|Extra-large RGB gaming mouse pad 900×400mm. 14 lighting modes, non-slip rubber base and smooth micro-textured surface.",
        "28|Asus RT-AC86U|29.90|5.0|1200|Home|img/product10.png|16|true|Dual-band WiFi router with MU-MIMO delivering speeds up to 2917 Mbps. Adaptive QoS and AiProtection keep your network fast and secure.",
        "29|PlayStation DualSense|12.00|5.0|1200|Games|img/product11.png|23|true|Next-gen wireless controller with haptic feedback and adaptive triggers. Feel the tension of a bowstring or rumble of a car in your hands.",
        "30|GXT 265|29.90|4.4|1000|Music|img/product12.png|30|true|Full-size mechanical gaming keyboard with RGB backlighting and tactile blue switches. Anti-ghosting with 26-key rollover. Durable aluminum top plate.",
        "31|Dome Camera XV4|29.90|5.0|1200|Security|img/product13.png|37|true|Advanced outdoor dome camera with 4K resolution, IP67 weatherproof and color night vision. Smart motion zones reduce false alerts.",
        "32|Dome Camera|50.00|4.8|120|Security|img/product14.png|44|true|Indoor HD dome camera with 1080p resolution and 360° pan. Night vision up to 10m, motion detection alerts and two-way audio.",
        "33|T27 Wireless|34.10|4.8|2400|Music|img/product15.png|51|true|Wireless gaming mouse with 16000 DPI sensor, 6 programmable buttons and 70-hour battery life. Lightweight 95g design for marathon sessions.",
    };

    public static void Seed(AppDbContext db)
    {
        if (db.Users.Any()) return;

        // The first admin is configurable so every deployment starts with its
        // own credentials instead of a hard-coded account.
        var adminEmail = Env("STUFFSUS_ADMIN_EMAIL") ?? "admin@example.com";
        var adminPassword = Env("STUFFSUS_ADMIN_PASSWORD") ?? "Admin123!";
        db.Users.Add(new User
        {
            Name = "Admin",
            Email = adminEmail,
            PasswordHash = PasswordHelper.Hash(adminPassword),
            Role = "Admin",
            EmailVerified = true
        });

        // Optional demo customer, only when explicitly requested.
        var seedDemo = Env("STUFFSUS_SEED_DEMO");
        if (seedDemo is "1" || string.Equals(seedDemo, "true", StringComparison.OrdinalIgnoreCase))
        {
            db.Users.Add(new User
            {
                Name = "Demo Customer",
                Email = "demo@example.com",
                PasswordHash = PasswordHelper.Hash("Demo1234!"),
                Role = "Customer",
                EmailVerified = true
            });
        }

        var categories = new[]
        {
            new Category { Name = "Home",     Icon = "img/house.svg",   Image = "img/product1.png",  SortOrder = 1 },
            new Category { Name = "Phone",    Icon = "img/phone.svg",   Image = "img/product7.png",  SortOrder = 2 },
            new Category { Name = "Music",    Icon = "img/music.svg",   Image = "img/product2.png",  SortOrder = 3 },
            new Category { Name = "Security", Icon = "img/unlock.svg",  Image = "img/product6.png",  SortOrder = 4 },
            new Category { Name = "Games",    Icon = "img/game.svg",    Image = "img/product5.png",  SortOrder = 5 },
            new Category { Name = "Other",    Icon = "img/gift.svg",    Image = "img/product10.png", SortOrder = 6 }
        };
        db.Categories.AddRange(categories);
        db.SaveChanges();

        var catIds = db.Categories.ToDictionary(c => c.Name, c => c.Id);
        foreach (var row in ProductRows)
        {
            var f = row.Split('|');
            db.Products.Add(new Product
            {
                Name = f[1],
                Slug = SlugHelper.Create(f[1]),
                Description = f[9],
                Price = decimal.Parse(f[2], System.Globalization.CultureInfo.InvariantCulture),
                Rating = double.Parse(f[3], System.Globalization.CultureInfo.InvariantCulture),
                ReviewCount = int.Parse(f[4]),
                BaseRating = double.Parse(f[3], System.Globalization.CultureInfo.InvariantCulture),
                BaseReviewCount = int.Parse(f[4]),
                CategoryId = catIds[f[5]],
                Image = f[6],
                Stock = int.Parse(f[7]),
                Featured = f[8] == "true"
            });
        }

        db.SiteSettings.Add(new SiteSettings());
        db.SaveChanges();
    }

    private static string? Env(string name)
    {
        var value = Environment.GetEnvironmentVariable(name)?.Trim();
        return string.IsNullOrWhiteSpace(value) ? null : value;
    }
}
