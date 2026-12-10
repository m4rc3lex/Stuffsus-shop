/* Stuffsus — newsletter unsubscribe page */
(function () {
    'use strict';
    var COPY = {
        es: {
            title: 'Baja de la newsletter',
            done: 'Listo. Ya no recibirás más emails de novedades de Stuffsus.',
            missing: 'Este enlace no es válido o está incompleto.',
            error: 'No se pudo procesar la baja. Inténtalo de nuevo en unos minutos.',
            home: 'Volver a la tienda'
        },
        en: {
            title: 'Newsletter unsubscribe',
            done: 'Done. You will no longer receive Stuffsus news emails.',
            missing: 'This link is invalid or incomplete.',
            error: 'We could not process the unsubscribe request. Please try again later.',
            home: 'Back to the shop'
        }
    };
    var lang = (document.documentElement.lang || navigator.language || 'es').slice(0, 2).toLowerCase();
    if (lang !== 'es') lang = 'en';
    var t = COPY[lang];

    document.title = t.title + ' — Stuffsus';
    document.getElementById('unsubscribe-title').textContent = t.title;
    document.getElementById('unsubscribe-home').textContent = t.home;
    var status = document.getElementById('unsubscribe-status');
    status.textContent = '…';

    var token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
        status.textContent = t.missing;
        status.classList.add('is-error');
        return;
    }

    fetch('/api/newsletter/unsubscribe?token=' + encodeURIComponent(token))
        .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
                return { ok: res.ok, data: data };
            });
        })
        .then(function (result) {
            if (!result.ok) {
                status.textContent = result.data.error || t.error;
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
