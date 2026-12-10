/* Stuffsus — cookie consent banner (essential cookies only, no tracking) */
(function () {
    'use strict';
    var KEY = 'stuffsus_cookie_consent';
    try {
        if (localStorage.getItem(KEY)) return;
    } catch (e) {
        return; // storage unavailable: do not nag on every page
    }

    var lang = (document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase();
    var COPY = {
        es: {
            text: 'Usamos cookies propias para recordar tu idioma, tu moneda y tu carrito. No usamos cookies publicitarias ni de seguimiento.',
            accept: 'Aceptar todo', reject: 'Solo esenciales', more: 'Más información'
        },
        en: {
            text: 'We use our own cookies to remember your language, currency and cart. We do not use advertising or tracking cookies.',
            accept: 'Accept all', reject: 'Essential only', more: 'Learn more'
        },
        fr: {
            text: 'Nous utilisons nos propres cookies pour mémoriser votre langue, votre devise et votre panier. Aucun cookie publicitaire.',
            accept: 'Tout accepter', reject: 'Essentiels', more: 'En savoir plus'
        },
        de: {
            text: 'Wir verwenden eigene Cookies für Sprache, Währung und Warenkorb. Keine Werbe- oder Tracking-Cookies.',
            accept: 'Alle akzeptieren', reject: 'Nur notwendige', more: 'Mehr erfahren'
        },
        pt: {
            text: 'Usamos cookies próprios para recordar o teu idioma, a tua moeda e o teu carrinho. Não usamos cookies publicitários.',
            accept: 'Aceitar tudo', reject: 'Apenas essenciais', more: 'Saber mais'
        },
        ja: {
            text: '言語・通貨・カートを記憶するため、自社Cookieのみを使用しています。広告・追跡Cookieは使用しません。',
            accept: 'すべて同意', reject: '必須のみ', more: '詳細'
        }
    };
    var t = COPY[lang] || COPY.en;

    var style = document.createElement('style');
    style.textContent = [
        '.ss-cookie{position:fixed;left:16px;right:16px;bottom:16px;z-index:999;max-width:760px;',
        'margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:16px 18px;',
        'background:#1a1a1a;color:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.3);',
        'font-family:inherit;font-size:.85rem;line-height:1.5}',
        '.ss-cookie p{margin:0;flex:1 1 320px}',
        '.ss-cookie a{color:#fff;text-decoration:underline;white-space:nowrap}',
        '.ss-cookie__actions{display:flex;gap:8px;flex-wrap:wrap}',
        '.ss-cookie button{border:1px solid rgba(255,255,255,.5);background:transparent;color:#fff;',
        'border-radius:20px;padding:8px 16px;font:inherit;font-weight:700;cursor:pointer}',
        '.ss-cookie button[data-consent="all"]{background:#fff;color:#1a1a1a;border-color:#fff}',
        '.ss-cookie button:hover{opacity:.85}'
    ].join('');
    document.head.appendChild(style);

    var box = document.createElement('div');
    box.className = 'ss-cookie';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-live', 'polite');
    box.innerHTML =
        '<p>' + t.text + ' <a href="/legal.html#cookies">' + t.more + '</a></p>' +
        '<div class="ss-cookie__actions">' +
        '<button type="button" data-consent="essential">' + t.reject + '</button>' +
        '<button type="button" data-consent="all">' + t.accept + '</button>' +
        '</div>';
    document.body.appendChild(box);

    box.addEventListener('click', function (e) {
        var choice = e.target.closest('[data-consent]');
        if (!choice) return;
        try { localStorage.setItem(KEY, choice.dataset.consent); } catch (err) { /* ignore */ }
        box.remove();
    });
})();
