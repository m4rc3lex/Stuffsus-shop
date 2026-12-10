/* Stuffsus — shared API client and preferences */
(function (global) {
    'use strict';

    var BASE = global.STUFFSUS_API || '';
    var KEYS = {
        token: 'stuffsus_token',
        user: 'stuffsus_user',
        cart: 'stuffsus_cart_id',
        theme: 'stuffsus_theme',
        lang: 'stuffsus_lang',
        curr: 'stuffsus_currency',
        rates: 'stuffsus_rates',
        visit: 'stuffsus_last_visit'
    };

    var CURRENCIES = {
        USD: { sym: '$', rate: 1 },
        EUR: { sym: '€', rate: 0.92 },
        GBP: { sym: '£', rate: 0.79 },
        JPY: { sym: '¥', rate: 149 },
        CAD: { sym: 'C$', rate: 1.36 },
        AUD: { sym: 'A$', rate: 1.52 }
    };
    var LOCALES = {
        en: 'en-US', es: 'es-ES', fr: 'fr-FR',
        de: 'de-DE', pt: 'pt-BR', ja: 'ja-JP'
    };

    function mergeRates(rates) {
        if (!rates) return;
        Object.keys(CURRENCIES).forEach(function (code) {
            var value = Number(rates[code]);
            if (value > 0 && value <= 100000) CURRENCIES[code].rate = value;
        });
        CURRENCIES.USD.rate = 1; // the catalog is priced in USD
    }
    // Rates come from /api/site so an admin edit changes the storefront.
    function setRates(rates) {
        mergeRates(rates);
        try { localStorage.setItem(KEYS.rates, JSON.stringify(rates || {})); }
        catch (e) { /* storage disabled */ }
    }
    try { mergeRates(JSON.parse(localStorage.getItem(KEYS.rates) || 'null')); }
    catch (e) { /* ignore corrupt cache */ }

    function token() { return localStorage.getItem(KEYS.token) || ''; }
    function user() {
        try { return JSON.parse(localStorage.getItem(KEYS.user) || 'null'); }
        catch (e) { return null; }
    }
    function setSession(result) {
        localStorage.setItem(KEYS.token, result.token);
        localStorage.setItem(KEYS.user, JSON.stringify(result.user));
    }
    function clearSession() {
        localStorage.removeItem(KEYS.token);
        localStorage.removeItem(KEYS.user);
    }
    function cartId() {
        var id = localStorage.getItem(KEYS.cart);
        if (!id) {
            id = (global.crypto && crypto.randomUUID)
                ? crypto.randomUUID()
                : 'c' + Date.now() + Math.random().toString(36).slice(2);
            localStorage.setItem(KEYS.cart, id);
        }
        return id;
    }

    async function api(path, options) {
        options = options || {};
        var headers = { 'X-Cart-Id': cartId() };
        var tok = token();
        if (tok) headers['Authorization'] = 'Bearer ' + tok;
        if (options.body !== undefined) headers['Content-Type'] = 'application/json';
        var res;
        try {
            res = await fetch(BASE + path, {
                method: options.method || 'GET',
                headers: headers,
                body: options.body !== undefined ? JSON.stringify(options.body) : undefined
            });
        } catch (e) {
            throw new Error('No se pudo conectar con el servidor. ¿Está ejecutándose el backend?');
        }
        var data = null;
        try { data = await res.json(); } catch (e) { /* empty response */ }
        if (!res.ok) {
            var message = (data && (data.error || data.title)) || ('Error ' + res.status);
            var err = new Error(message);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    async function upload(path, file) {
        var headers = { 'X-Cart-Id': cartId() };
        var tok = token();
        if (tok) headers['Authorization'] = 'Bearer ' + tok;
        var form = new FormData();
        form.append('file', file);
        var res;
        try {
            res = await fetch(BASE + path, { method: 'POST', headers: headers, body: form });
        } catch (e) {
            throw new Error('No se pudo subir la imagen. Comprueba la conexión con el servidor.');
        }
        var data = null;
        try { data = await res.json(); } catch (e) { /* empty response */ }
        if (!res.ok) {
            var message = (data && (data.error || data.title)) || ('Error ' + res.status);
            var err = new Error(message);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    function currency() { return localStorage.getItem(KEYS.curr) || 'USD'; }
    function setCurrency(code) { localStorage.setItem(KEYS.curr, code); }
    function formatPrice(usd) {
        var code = currency();
        var c = CURRENCIES[code] || CURRENCIES.USD;
        var value = Number(usd || 0) * c.rate;
        var digits = code === 'JPY' ? 0 : 2;
        try {
            return new Intl.NumberFormat(LOCALES[lang()] || 'en-US', {
                style: 'currency',
                currency: code,
                minimumFractionDigits: digits,
                maximumFractionDigits: digits
            }).format(value);
        } catch (e) {
            return code === 'JPY' ? c.sym + Math.round(value) : c.sym + value.toFixed(2);
        }
    }
    function lang() { return localStorage.getItem(KEYS.lang) || 'en'; }
    function setLang(code) { localStorage.setItem(KEYS.lang, code); }
    function theme() { return localStorage.getItem(KEYS.theme) || 'light'; }
    function setTheme(value) { localStorage.setItem(KEYS.theme, value); }
    function applyTheme(dark) {
        if (dark) document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
    }
    function reviewsLabel(n) {
        n = Number(n || 0);
        if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k Reviews';
        return n + ' Reviews';
    }
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function toast(message, type) {
        var host = document.getElementById('ss-toasts');
        if (!host) {
            host = document.createElement('div');
            host.id = 'ss-toasts';
            document.body.appendChild(host);
        }
        var el = document.createElement('div');
        el.className = 'ss-toast' + (type === 'error' ? ' ss-toast--error' : '');
        el.textContent = message;
        host.appendChild(el);
        setTimeout(function () { el.classList.add('ss-toast--out'); }, 3200);
        setTimeout(function () { el.remove(); }, 3700);
    }

    global.SS = {
        KEYS: KEYS, CURRENCIES: CURRENCIES, api: api, upload: upload,
        token: token, user: user, setSession: setSession, clearSession: clearSession,
        cartId: cartId, currency: currency, setCurrency: setCurrency,
        formatPrice: formatPrice, setRates: setRates, lang: lang, setLang: setLang,
        theme: theme, setTheme: setTheme, applyTheme: applyTheme,
        reviewsLabel: reviewsLabel, escapeHtml: escapeHtml, toast: toast
    };
})(window);
