/* Stuffsus — progressive web app registration */
(function () {
    'use strict';
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {
            /* Offline support is a progressive enhancement: ignore failures. */
        });
    });
})();
