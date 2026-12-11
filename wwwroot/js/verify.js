/* Stuffsus — email verification page */
(function () {
    'use strict';
    var COPY = {
        es: {
            title: 'Verificar email',
            done: 'Email verificado. Ya puedes disfrutar de tu cuenta.',
            missing: 'Este enlace no es válido o está incompleto.',
            expired: 'El enlace no es válido o ha caducado. Pide uno nuevo desde tu cuenta.',
            error: 'No se pudo verificar el email. Inténtalo de nuevo en unos minutos.',
            home: 'Volver a la tienda'
        },
        en: {
            title: 'Verify email',
            done: 'Email verified. Your account is now confirmed.',
            missing: 'This link is invalid or incomplete.',
            expired: 'This link is invalid or has expired. Request a new one from your account.',
            error: 'We could not verify the email. Please try again later.',
            home: 'Back to the shop'
        }
    };
    var lang = (document.documentElement.lang || navigator.language || 'es').slice(0, 2).toLowerCase();
    if (lang !== 'es') lang = 'en';
    var t = COPY[lang];

    document.title = t.title + ' — Stuffsus';
    document.getElementById('verify-title').textContent = t.title;
    document.getElementById('verify-home').textContent = t.home;
    var status = document.getElementById('verify-status');
    status.textContent = '…';

    var token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
        status.textContent = t.missing;
        status.classList.add('is-error');
        return;
    }

    // Keep the token out of the address bar and browser history.
    try {
        var clean = new URL(window.location.href);
        clean.searchParams.delete('token');
        window.history.replaceState({}, '', clean.pathname + clean.search);
    } catch (e) { /* older browsers */ }

    fetch('/api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token })
    })
        .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
                return { ok: res.ok, data: data };
            });
        })
        .then(function (result) {
            if (!result.ok) {
                status.textContent = result.data.error || t.expired;
                status.classList.add('is-error');
                return;
            }
            status.textContent = t.done;
            status.classList.add('is-ok');
        })
        .catch(function () {
            status.textContent = t.error;
            status.classList.add('is-error');
        });
})();
