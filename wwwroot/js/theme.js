/* Stuffsus — apply the saved appearance before the page paints */
(function () {
    'use strict';
    try {
        if (localStorage.getItem('stuffsus_theme') === 'dark')
            document.documentElement.setAttribute('data-theme', 'dark');
    } catch (e) { /* storage disabled */ }
})();
