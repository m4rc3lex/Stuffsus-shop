/* Stuffsus — login / registration against the C# API */
(function () {
    'use strict';
    var S = window.SS;
    var $ = function (id) { return document.getElementById(id); };

    var isDark = S.theme() === 'dark';
    var SUN = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
    var MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    function applyTheme(dark) {
        S.applyTheme(dark);
        $('theme-icon').innerHTML = dark ? SUN : MOON;
    }
    applyTheme(isDark);
    $('theme-btn').addEventListener('click', function () {
        isDark = !isDark;
        applyTheme(isDark);
        S.setTheme(isDark ? 'dark' : 'light');
    });

    // Already signed in? (but still allow opening a password-reset link)
    var resetToken = new URLSearchParams(window.location.search).get('reset');
    if (!resetToken && S.token() && S.user()) { window.location.replace('/index.html'); return; }

    var tabLogin = $('tab-login'), tabRegister = $('tab-register');
    var tabsBar = document.querySelector('.auth-tabs');
    var formsWrap = document.querySelector('.auth-forms-wrap');
    function showPanel(name) {
        $('forgot-panel').hidden = name !== 'forgot';
        $('reset-panel').hidden = name !== 'reset';
        tabsBar.hidden = !!name;
        formsWrap.hidden = !!name;
        clearErrors();
    }
    function switchTab(toReg) {
        tabLogin.classList.toggle('auth-tab--active', !toReg);
        tabRegister.classList.toggle('auth-tab--active', toReg);
        $('tab-indicator').classList.toggle('auth-tab-indicator--reg', toReg);
        $('forms-slider').classList.toggle('auth-forms-slider--reg', toReg);
        clearErrors();
    }
    tabLogin.addEventListener('click', function () { switchTab(false); });
    tabRegister.addEventListener('click', function () { switchTab(true); });

    function showError(id, msg) {
        var el = $(id);
        el.textContent = msg;
        el.classList.add('auth-error--show');
    }
    function clearErrors() {
        ['login-error', 'reg-error', 'forgot-error', 'reset-error'].forEach(function (id) {
            $(id).textContent = '';
            $(id).classList.remove('auth-error--show');
        });
    }
    async function finish(result) {
        S.setSession(result);
        try { await S.api('/api/cart/merge', { method: 'POST' }); } catch (e) { /* non-blocking */ }
        window.location.replace('/index.html');
    }
    ['btn-login', 'btn-register', 'btn-guest', 'btn-forgot-send', 'btn-reset'].forEach(function (id) { $(id).dataset.label = $(id).textContent; });
    function busy(btn, value) {
        btn.disabled = value;
        btn.textContent = value ? 'Please wait…' : btn.dataset.label;
    }

    $('btn-login').addEventListener('click', async function () {
        clearErrors();
        var email = $('login-email').value.trim();
        var password = $('login-pass').value;
        if (!email || !password) { showError('login-error', 'Please fill all fields.'); return; }
        busy(this, true);
        try {
            finish(await S.api('/api/auth/login', { method: 'POST', body: { email: email, password: password } }));
        } catch (e) { showError('login-error', e.message); busy(this, false); }
    });
    $('login-pass').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') $('btn-login').click();
    });

    $('btn-register').addEventListener('click', async function () {
        clearErrors();
        var name = $('reg-name').value.trim();
        var email = $('reg-email').value.trim();
        var password = $('reg-pass').value;
        var confirm = $('reg-pass2').value;
        if (!name || !email || !password || !confirm) { showError('reg-error', 'Please fill all fields.'); return; }
        if (password.length < 6) { showError('reg-error', 'Password must be at least 6 characters.'); return; }
        if (password !== confirm) { showError('reg-error', 'Passwords do not match.'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError('reg-error', 'Enter a valid email.'); return; }
        busy(this, true);
        try {
            finish(await S.api('/api/auth/register', { method: 'POST', body: { name: name, email: email, password: password } }));
        } catch (e) { showError('reg-error', e.message); busy(this, false); }
    });
    $('reg-pass2').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') $('btn-register').click();
    });

    $('btn-guest').addEventListener('click', async function () {
        busy(this, true);
        try { finish(await S.api('/api/auth/guest', { method: 'POST' })); }
        catch (e) { S.toast(e.message, 'error'); busy(this, false); }
    });

    // ── Forgot / reset password ─────────────────────────────────────────────
    $('btn-forgot').addEventListener('click', function () {
        $('forgot-email').value = $('login-email').value.trim();
        $('forgot-info').classList.remove('auth-info--show');
        showPanel('forgot');
        $('forgot-email').focus();
    });
    $('btn-forgot-back').addEventListener('click', function () {
        switchTab(false);
        showPanel(null);
    });
    $('btn-forgot-send').addEventListener('click', async function () {
        var address = $('forgot-email').value.trim();
        $('forgot-info').classList.remove('auth-info--show');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
            showError('forgot-error', 'Enter a valid email.');
            return;
        }
        busy(this, true);
        try {
            var result = await S.api('/api/auth/forgot-password', { method: 'POST', body: { email: address } });
            var info = $('forgot-info');
            info.textContent = result.message || 'If the account exists, you will receive a reset link shortly.';
            info.classList.add('auth-info--show');
        } catch (e) {
            showError('forgot-error', e.message);
        }
        busy(this, false);
    });
    $('forgot-email').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') $('btn-forgot-send').click();
    });

    $('btn-reset').addEventListener('click', async function () {
        var password = $('reset-pass').value;
        var confirm = $('reset-pass2').value;
        $('reset-info').classList.remove('auth-info--show');
        if (!resetToken) {
            showError('reset-error', 'This reset link is not valid. Request a new one.');
            return;
        }
        if (password.length < 6) {
            showError('reset-error', 'Password must be at least 6 characters.');
            return;
        }
        if (password !== confirm) {
            showError('reset-error', 'Passwords do not match.');
            return;
        }
        busy(this, true);
        try {
            await S.api('/api/auth/reset-password', { method: 'POST', body: { token: resetToken, password: password } });
            var info = $('reset-info');
            info.textContent = 'Password updated. Redirecting to log in…';
            info.classList.add('auth-info--show');
            setTimeout(function () { window.location.replace('/login.html'); }, 1500);
        } catch (e) {
            showError('reset-error', e.message);
            busy(this, false);
        }
    });
    $('reset-pass2').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') $('btn-reset').click();
    });
    $('btn-reset-login').addEventListener('click', function () {
        window.location.replace('/login.html');
    });

    if (resetToken) showPanel('reset');
})();
