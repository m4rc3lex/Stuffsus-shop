/* Stuffsus — administration panel (API driven) */
(function () {
    'use strict';

    var S = window.SS;
    var $ = function (id) { return document.getElementById(id); };
    var esc = S.escapeHtml;
    var money = S.formatPrice;
    var state = {
        products: [], categories: [], orders: [], users: [], coupons: [], site: null,
        reviews: [], audit: [], messages: [], stockAlerts: [], returns: [],
        selected: new Set(), selectedOrders: new Set(),
        selectedUsers: new Set(), selectedSubs: new Set(), selectedReviews: new Set(),
        selectedMessages: new Set(), selectedAlerts: new Set(),
        orderPage: 1, orderPages: 1, userPage: 1, userPages: 1,
        productPage: 1, productPages: 1, returnPage: 1, returnPages: 1,
        dashboardDays: 14
    };
    var PANELS = {
        dashboard: ['Dashboard', 'Overview of your store'],
        products: ['Products', 'Create, edit and remove products'],
        categories: ['Categories', 'Organize your catalog'],
        orders: ['Orders', 'Track and manage customer orders'],
        returns: ['Returns', 'Review returns and issue refunds'],
        messages: ['Messages', 'Read and answer messages from the contact form'],
        stockAlerts: ['Stock alerts', 'Customers waiting for products to come back'],
        coupons: ['Coupons', 'Discount codes for your customers'],
        reviews: ['Reviews', 'Moderate customer reviews before publishing them'],
        users: ['Users', 'Manage accounts and permissions'],
        site: ['Site content', 'Edit the text shown on the storefront'],
        newsletter: ['Newsletter', 'People subscribed to your updates'],
        audit: ['Audit log', 'History of changes made by administrators'],
        backup: ['Backup', 'Download or restore the SQLite database']
    };

    S.applyTheme(S.theme() === 'dark');

    // ── Auth gate ──────────────────────────────────────────────────────────
    (async function init() {
        if (S.token() && S.user()) {
            try {
                var me = await S.api('/api/auth/me');
                S.setSession({ token: S.token(), user: me });
                if (me.role === 'Admin') { showApp(me); return; }
            } catch (e) { /* show login */ }
            S.clearSession();
        }
        $('adm-login').hidden = false;
        $('adm-app').hidden = true;
    })();

    $('adm-login-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var err = $('adm-login-error');
        err.textContent = '';
        try {
            var result = await S.api('/api/auth/login', {
                method: 'POST',
                body: { email: $('adm-email').value.trim(), password: $('adm-pass').value }
            });
            if (result.user.role !== 'Admin') {
                S.clearSession();
                err.textContent = 'This account is not an administrator.';
                return;
            }
            S.setSession(result);
            showApp(result.user);
        } catch (ex) { err.textContent = ex.message; }
    });

    function showApp(me) {
        $('adm-login').hidden = true;
        $('adm-app').hidden = false;
        $('adm-user-name').textContent = me.name;
        $('adm-avatar').textContent = (me.name || 'A').charAt(0).toUpperCase();
        initSidebar();
        loadAll();
    }

    // ── Collapsible sidebar ───────────────────────────────────────────────
    var SIDE_KEY = 'stuffsus_admin_sidebar_hidden';
    function setSidebar(hidden) {
        $('adm-app').classList.toggle('adm-app--side-hidden', hidden);
        $('adm-side-toggle').textContent = hidden ? '☰ Menú' : '✕ Ocultar';
        localStorage.setItem(SIDE_KEY, hidden ? '1' : '0');
    }
    function initSidebar() {
        var pref = localStorage.getItem(SIDE_KEY);
        setSidebar(pref === null ? window.innerWidth <= 800 : pref === '1');
    }
    $('adm-side-toggle').addEventListener('click', function () {
        setSidebar(!$('adm-app').classList.contains('adm-app--side-hidden'));
    });
    $('adm-side-overlay').addEventListener('click', function () { setSidebar(true); });
    window.addEventListener('resize', function () {
        if (window.innerWidth > 800 && $('adm-app').classList.contains('adm-app--side-hidden')) {
            setSidebar(false);
        }
    });

    $('adm-logout').addEventListener('click', function () {
        S.clearSession();
        window.location.reload();
    });
    $('adm-theme').addEventListener('click', function () {
        var dark = S.theme() !== 'dark';
        S.applyTheme(dark);
        S.setTheme(dark ? 'dark' : 'light');
    });

    // ── Navigation ─────────────────────────────────────────────────────────
    document.querySelectorAll('.adm-nav-btn[data-panel]').forEach(function (btn) {
        btn.addEventListener('click', function () { showPanel(btn.dataset.panel); });
    });
    document.querySelectorAll('[data-goto]').forEach(function (btn) {
        btn.addEventListener('click', function () { showPanel(btn.dataset.goto); });
    });
    function showPanel(name) {
        document.querySelectorAll('.adm-nav-btn[data-panel]').forEach(function (b) {
            b.classList.toggle('adm-nav-btn--active', b.dataset.panel === name);
        });
        document.querySelectorAll('.adm-panel').forEach(function (p) {
            p.classList.toggle('adm-panel--active', p.id === 'panel-' + name);
        });
        $('adm-page-title').textContent = PANELS[name][0];
        $('adm-page-sub').textContent = PANELS[name][1];
        if (name === 'dashboard') loadDashboard();
        if (name === 'products') loadProducts();
        if (name === 'categories') loadCategories();
        if (name === 'orders') loadOrders();
        if (name === 'returns') loadReturns();
        if (name === 'messages') loadMessages();
        if (name === 'stockAlerts') loadStockAlerts();
        if (name === 'coupons') loadCoupons();
        if (name === 'reviews') loadReviews();
        if (name === 'users') loadUsers();
        if (name === 'site') loadSiteForm();
        if (name === 'newsletter') loadNewsletter();
        if (name === 'audit') loadAudit();
        if (name === 'backup') loadHealth();
    }

    async function loadAll() {
        try {
            var results = await Promise.all([
                S.api('/api/admin/products'), S.api('/api/admin/categories')
            ]);
            state.products = results[0]; state.categories = results[1];
        } catch (e) { S.toast(e.message, 'error'); }
        loadDashboard();
    }

    // ── Modal helpers ──────────────────────────────────────────────────────
    var modalReturnFocus = null;
    function focusables(root) {
        return Array.prototype.filter.call(
            root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
            function (el) { return el.offsetParent !== null || el.getClientRects().length > 0; });
    }
    function closeModal() {
        var m = $('adm-modal');
        m.classList.remove('adm-modal--open');
        m.setAttribute('aria-hidden', 'true');
        if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus();
        modalReturnFocus = null;
    }
    document.querySelectorAll('[data-close-modal]').forEach(function (el) {
        el.addEventListener('click', closeModal);
    });
    document.addEventListener('keydown', function (e) {
        var open = $('adm-modal').classList.contains('adm-modal--open');
        if (!open) return;
        if (e.key === 'Escape') { closeModal(); return; }
        if (e.key !== 'Tab') return;
        var targets = focusables($('adm-modal'));
        if (!targets.length) return;
        var first = targets[0], last = targets[targets.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    });

    function openModal(title, html, onSubmit, submitLabel) {
        $('adm-modal-title').textContent = title;
        var form = $('adm-modal-form');
        form.innerHTML = html + '<div class="adm-modal__actions">' +
            '<button type="button" class="adm-btn" data-close-modal>Cancel</button>' +
            (onSubmit ? '<button type="submit" class="adm-btn adm-btn--primary">' + (submitLabel || 'Save') + '</button>' : '') +
            '</div>';
        form.querySelectorAll('[data-close-modal]').forEach(function (b) { b.addEventListener('click', closeModal); });
        form.onsubmit = onSubmit ? async function (e) {
            e.preventDefault();
            var data = {};
            new FormData(form).forEach(function (v, k) { data[k] = v; });
            form.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { data[cb.name] = cb.checked; });
            var btn = form.querySelector('[type="submit"]');
            btn.disabled = true;
            try { await onSubmit(data); closeModal(); }
            catch (err) { S.toast(err.message, 'error'); }
            btn.disabled = false;
        } : null;
        modalReturnFocus = document.activeElement;
        $('adm-modal').classList.add('adm-modal--open');
        $('adm-modal').setAttribute('aria-hidden', 'false');
        var targets = focusables($('adm-modal'));
        if (targets.length) targets[0].focus();
    }

    function field(label, name, value, type) {
        return '<label class="adm-field">' + esc(label) + '<input class="adm-input" name="' + name +
            '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '"></label>';
    }
    async function openInvoice(id) {
        var win = window.open('', '_blank');
        if (!win) { S.toast('Enable pop-ups to open the invoice', 'error'); return; }
        win.document.write('<p style="font-family:Arial,sans-serif;padding:24px">Loading invoice…</p>');
        try {
            var res = await fetch('/api/orders/' + id + '/invoice', {
                headers: { 'Authorization': 'Bearer ' + S.token(), 'X-Cart-Id': S.cartId() }
            });
            if (!res.ok) throw new Error('Invoice unavailable');
            var html = await res.text();
            var url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
            win.location = url;
            setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        } catch (err) {
            win.close();
            S.toast(err.message, 'error');
        }
    }
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-invoice-order]');
        if (btn) openInvoice(btn.dataset.invoiceOrder);
    });
    function textarea(label, name, value) {
        return '<label class="adm-field adm-field--wide">' + esc(label) +
            '<textarea class="adm-textarea" name="' + name + '">' + esc(value || '') + '</textarea></label>';
    }
    function selectField(label, name, options, selected) {
        return '<label class="adm-field">' + esc(label) + '<select class="adm-select" name="' + name + '">' +
            options.map(function (o) {
                var val = typeof o === 'string' ? o : o.value;
                var txt = typeof o === 'string' ? o : o.label;
                return '<option value="' + esc(val) + '"' + (String(selected) === String(val) ? ' selected' : '') + '>' + esc(txt) + '</option>';
            }).join('') + '</select></label>';
    }
    function checkField(label, name, checked) {
        return '<label class="adm-check"><input type="checkbox" name="' + name + '"' + (checked ? ' checked' : '') + '> ' + esc(label) + '</label>';
    }
    function categoryOptions() {
        return state.categories.map(function (c) { return { value: c.id, label: c.name }; });
    }
    function badge(text, kind) { return '<span class="adm-badge adm-badge--' + (kind || '') + '">' + esc(text) + '</span>'; }

    // ── Dashboard ──────────────────────────────────────────────────────────
    async function loadDashboard() {
        try {
            var d = await S.api('/api/admin/summary?days=' + state.dashboardDays);
            $('dash-days').value = String(state.dashboardDays);
            $('dash-cards').innerHTML = [
                ['Products', d.products, 'Live catalog'],
                ['Orders', d.orders, d.pending + ' pending'],
                ['Users', d.users, d.newUsers + ' new in this period'],
                ['Revenue', money(d.revenue), 'Excluding cancelled'],
                ['Avg. order', money(d.avgOrderValue), 'Per paid order'],
                ['Unread messages', d.unreadMessages, 'Contact inbox'],
                ['Stock alerts', d.pendingAlerts, 'Customers waiting'],
                ['Pending reviews', d.pendingReviews, 'Awaiting moderation'],
                ['Returns', d.pendingReturns, d.returnsTotal + ' total · ' + money(d.refundedAmount) + ' refunded']
            ].map(function (c) {
                return '<div class="adm-card"><div class="adm-card__label">' + c[0] + '</div>' +
                    '<div class="adm-card__value">' + esc(c[1]) + '</div><div class="adm-card__hint">' + esc(c[2]) + '</div></div>';
            }).join('');
            $('dash-sales-chart').innerHTML = salesChart(d.salesByDay);
            $('dash-status-chart').innerHTML = statusChart(d.ordersByStatus);
            $('dash-top-products').innerHTML = topProducts(d.topProducts);
            $('dash-orders').innerHTML = orderTable(d.recentOrders, true);
            $('dash-stock').innerHTML = d.lowStock.length ? productTable(d.lowStock) :
                '<p class="adm-empty">All products have healthy stock.</p>';
        } catch (e) { S.toast(e.message, 'error'); }
    }

    function salesChart(points) {
        if (!points || !points.length) return '<p class="adm-empty adm-empty--sm">No data.</p>';
        var max = Math.max.apply(null, points.map(function (p) { return Number(p.revenue) || 0; }).concat([1]));
        return '<div class="adm-chart">' + points.map(function (p) {
            var ratio = (Number(p.revenue) || 0) / max;
            var h = ratio > 0 ? Math.max(3, Math.round(ratio * 100)) : 1;
            return '<div class="adm-chart__col" title="' + esc(p.date) + ': ' + money(p.revenue) +
                ' · ' + p.orders + ' orders"><span class="adm-chart__value">' +
                (p.revenue > 0 ? money(p.revenue) : '') + '</span>' +
                '<div style="flex:1;display:flex;align-items:flex-end;width:100%"><div class="adm-chart__bar" style="height:' + h + '%"></div></div>' +
                '<span class="adm-chart__label">' + esc(p.label) + '</span></div>';
        }).join('') + '</div>';
    }

    function statusChart(rows) {
        if (!rows || !rows.length) return '<p class="adm-empty adm-empty--sm">No orders.</p>';
        var max = Math.max.apply(null, rows.map(function (r) { return r.count; }).concat([1]));
        return rows.map(function (r) {
            var width = r.count > 0 ? Math.max(4, Math.round(r.count / max * 100)) : 0;
            return '<div class="adm-status-row"><span class="adm-status-row__name">' + esc(r.status) + '</span>' +
                '<div class="adm-status-row__track"><div class="adm-status-row__fill" style="width:' + width + '%"></div></div>' +
                '<span class="adm-status-row__num">' + r.count + '</span></div>';
        }).join('');
    }

    function topProducts(rows) {
        if (!rows || !rows.length) return '<p class="adm-empty adm-empty--sm">No sales in this period.</p>';
        return rows.map(function (p, i) {
            return '<div class="adm-top-row"><span class="adm-top-row__rank">' + (i + 1) + '</span>' +
                '<span class="adm-top-row__name" title="' + esc(p.name) + '">' + esc(p.name) + '</span>' +
                '<span class="adm-top-row__num">' + p.quantity + ' · ' + money(p.revenue) + '</span></div>';
        }).join('');
    }

    $('dash-days').addEventListener('change', function () {
        state.dashboardDays = parseInt(this.value, 10) || 14;
        loadDashboard();
    });

    // ── Products ───────────────────────────────────────────────────────────
    function productQuery() {
        var params = new URLSearchParams({
            paged: 'true', page: String(state.productPage), pageSize: '50'
        });
        var search = $('product-search').value.trim();
        var category = $('product-category').value;
        var status = $('product-status').value;
        var stock = $('product-stock').value;
        if (search) params.set('search', search);
        if (category) params.set('category', category);
        if (status) params.set('status', status);
        if (stock) params.set('stock', stock);
        return params.toString();
    }
    function fillProductCategories() {
        var select = $('product-category');
        if (!select) return;
        var current = select.value;
        select.innerHTML = '<option value="">All categories</option>' +
            state.categories.map(function (c) {
                return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
            }).join('');
        select.value = current;
    }
    async function loadProducts() {
        try {
            if (!state.categories.length) state.categories = await S.api('/api/admin/categories');
            fillProductCategories();
            var res = await S.api('/api/admin/products?' + productQuery());
            state.products = res.items || [];
            state.productPages = res.pages || 1;
            if (state.productPage > state.productPages) {
                state.productPage = Math.max(1, state.productPages);
                return loadProducts();
            }
            var ids = new Set(state.products.map(function (p) { return p.id; }));
            state.selected.forEach(function (id) { if (!ids.has(id)) state.selected.delete(id); });
            $('products-count').textContent = res.total + (res.total === 1 ? ' product' : ' products') +
                ' · ' + res.counts.active + ' active · ' + res.counts.lowStock + ' low stock · ' +
                res.counts.outOfStock + ' out of stock';
            $('products-table').innerHTML = productTable(state.products, true);
            renderPager('products-pager', state.productPage, state.productPages, 'products');
            updateBulkBar();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    function updateBulkBar() {
        var n = state.selected.size;
        $('products-bulk').hidden = n === 0;
        $('bulk-count').textContent = n + (n === 1 ? ' producto seleccionado' : ' productos seleccionados');
        var all = $('products-table').querySelector('[data-select-all]');
        var boxes = $('products-table').querySelectorAll('[data-select-product]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    function productTable(items, selectable) {
        if (!items.length) return '<p class="adm-empty">No products yet.</p>';
        var headSelect = selectable ? '<th><input type="checkbox" data-select-all aria-label="Seleccionar todos"></th>' : '';
        return '<table class="adm-table"><thead><tr>' + headSelect + '<th>Product</th><th>Category</th><th>Price</th>' +
            '<th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
            items.map(function (p) {
                var rowSelect = selectable ? '<td><input type="checkbox" data-select-product="' + p.id + '"' + (state.selected.has(p.id) ? ' checked' : '') + ' aria-label="Seleccionar ' + esc(p.name) + '"></td>' : '';
                return '<tr>' + rowSelect +
                    '<td><div style="display:flex;align-items:center;gap:10px"><img src="' + esc(p.image) + '" alt="">' +
                    '<div><strong>' + esc(p.name) + '</strong><br><span class="adm-subtitle">' + esc(p.category) + ' · ★ ' + p.rating + '</span></div></div></td>' +
                    '<td>' + esc(p.category) + '</td><td><strong>' + money(p.price) + '</strong></td>' +
                    '<td><input class="adm-input" type="number" min="0" style="width:80px" value="' + p.stock + '" data-stock="' + p.id + '"></td>' +
                    '<td>' + badge(p.isActive ? 'Active' : 'Hidden', p.isActive ? 'ok' : 'bad') +
                    (p.featured ? ' ' + badge('Featured', 'warn') : '') + '</td>' +
                    '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-act="edit-product" data-id="' + p.id + '">Edit</button>' +
                    '<button class="adm-btn adm-btn--sm adm-btn--danger" data-act="delete-product" data-id="' + p.id + '">Delete</button></div></td></tr>';
            }).join('') + '</tbody></table>';
    }
    $('product-new').addEventListener('click', function () { productModal(null); });
    $('product-filter-apply').addEventListener('click', function () {
        state.productPage = 1;
        loadProducts();
    });
    $('product-filter-clear').addEventListener('click', function () {
        $('product-search').value = '';
        $('product-category').value = '';
        $('product-status').value = '';
        $('product-stock').value = '';
        state.productPage = 1;
        loadProducts();
    });
    ['product-search'].forEach(function (id) {
        $(id).addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); state.productPage = 1; loadProducts(); }
        });
    });
    function productModal(p) {
        var isNew = !p;
        p = p || { name: '', description: '', price: 0, oldPrice: null, image: 'img/product1.png', categoryId: state.categories[0] ? state.categories[0].id : 1, rating: 4.5, reviewCount: 0, stock: 10, isActive: true, featured: false };
        openModal(isNew ? 'New product' : 'Edit product',
            '<div class="adm-form-grid">' +
            field('Name', 'name', p.name) + selectField('Category', 'categoryId', categoryOptions(), p.categoryId) +
            field('Price (USD)', 'price', p.price, 'number') + field('Old price (optional)', 'oldPrice', p.oldPrice, 'number') +
            field('Ruta de imagen', 'image', p.image) +
            '<div class="adm-field adm-field--wide"><label class="adm-field">Subir imagen desde el equipo' +
            '<input class="adm-input" type="file" name="imageFile" accept="image/png,image/jpeg,image/webp,image/gif"></label>' +
            '<img id="adm-image-preview" class="adm-preview" src="' + esc(p.image) + '" alt="Vista previa"></div>' +
            field('Rating', 'rating', p.rating, 'number') +
            field('Review count', 'reviewCount', p.reviewCount, 'number') + field('Stock', 'stock', p.stock, 'number') +
            textarea('Description', 'description', p.description) +
            '<div class="adm-check" style="grid-column:1/-1">' + checkField('Visible in store', 'isActive', p.isActive) + checkField('Featured recommendation', 'featured', p.featured) + '</div></div>',
            async function (data) {
                var body = {
                    name: data.name, description: data.description, price: Number(data.price),
                    oldPrice: data.oldPrice ? Number(data.oldPrice) : null, image: data.image,
                    categoryId: Number(data.categoryId), rating: Number(data.rating),
                    reviewCount: Number(data.reviewCount), stock: Number(data.stock),
                    isActive: !!data.isActive, featured: !!data.featured
                };
                await S.api(isNew ? '/api/admin/products' : '/api/admin/products/' + p.id, {
                    method: isNew ? 'POST' : 'PUT', body: body
                });
                S.toast(isNew ? 'Product created' : 'Product updated');
                loadProducts();
            });

        var fileInput = $('adm-modal-form').elements.imageFile;
        var preview = $('adm-image-preview');
        fileInput.addEventListener('change', async function () {
            var file = fileInput.files && fileInput.files[0];
            if (!file) return;
            var oldPath = $('adm-modal-form').elements.image.value;
            fileInput.disabled = true;
            try {
                var result = await S.upload('/api/admin/upload', file);
                $('adm-modal-form').elements.image.value = result.url;
                preview.src = result.url;
                S.toast('Imagen subida correctamente');
                if (oldPath.startsWith('/uploads/')) {
                    S.api('/api/admin/upload/' + oldPath.split('/').pop(), { method: 'DELETE' }).catch(function () {});
                }
            } catch (err) { S.toast(err.message, 'error'); }
            fileInput.disabled = false;
        });
    }
    $('products-table').addEventListener('click', function (e) {
        var all = e.target.closest('[data-select-all]');
        if (all) {
            $('products-table').querySelectorAll('[data-select-product]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selected.add(Number(box.dataset.selectProduct));
                else state.selected.delete(Number(box.dataset.selectProduct));
            });
            updateBulkBar();
            return;
        }
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var id = btn.dataset.id;
        var p = state.products.find(function (x) { return x.id === Number(id); });
        if (btn.dataset.act === 'edit-product' && p) productModal(p);
        if (btn.dataset.act === 'delete-product' && confirm('Delete "' + p.name + '"?')) {
            S.api('/api/admin/products/' + id, { method: 'DELETE' })
                .then(function () { state.selected.delete(Number(id)); S.toast('Product deleted'); loadProducts(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });
    $('products-table').addEventListener('change', function (e) {
        var pick = e.target.closest('[data-select-product]');
        if (pick) {
            var pid = Number(pick.dataset.selectProduct);
            if (pick.checked) state.selected.add(pid);
            else state.selected.delete(pid);
            updateBulkBar();
            return;
        }
        var input = e.target.closest('[data-stock]');
        if (!input) return;
        S.api('/api/admin/products/' + input.dataset.stock + '/stock', {
            method: 'PATCH', body: { stock: Number(input.value) }
        }).then(function () { S.toast('Stock updated'); loadDashboard(); })
          .catch(function (err) { S.toast(err.message, 'error'); });
    });
    $('bulk-clear').addEventListener('click', function () {
        state.selected.clear();
        $('products-table').querySelectorAll('[data-select-product]').forEach(function (box) { box.checked = false; });
        updateBulkBar();
    });
    $('bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selected);
        if (!ids.length) return;
        if (!confirm('¿Eliminar ' + ids.length + (ids.length === 1 ? ' producto seleccionado' : ' productos seleccionados') + '? Esta acción no se puede deshacer.')) return;
        var btn = this;
        btn.disabled = true;
        try {
            var res = await S.api('/api/admin/products/bulk-delete', {
                method: 'POST', body: { ids: ids }
            });
            state.selected.clear();
            S.toast(res.deleted + ' productos eliminados');
            loadProducts();
            loadDashboard();
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });
    $('dash-stock').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-act]');
        if (btn && btn.dataset.act === 'edit-product') {
            var p = state.products.find(function (x) { return x.id === Number(btn.dataset.id); });
            if (p) { showPanel('products'); productModal(p); }
        }
    });

    // ── Categories ─────────────────────────────────────────────────────────
    async function loadCategories() {
        try {
            state.categories = await S.api('/api/admin/categories');
            $('categories-table').innerHTML = state.categories.length ?
                '<table class="adm-table"><thead><tr><th>Name</th><th>Image</th><th>Icon</th><th>Products</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
                state.categories.map(function (c) {
                    return '<tr><td><strong>' + esc(c.name) + '</strong></td>' +
                        '<td>' + (c.image ? '<img src="' + esc(c.image) + '" alt="" style="width:38px;height:28px;object-fit:cover;border-radius:6px;display:block">' : '<span class="adm-subtitle">—</span>') + '</td>' +
                        '<td>' + esc(c.icon) + '</td>' +
                        '<td>' + c.productCount + '</td><td>' + badge(c.isActive ? 'Active' : 'Hidden', c.isActive ? 'ok' : 'bad') + '</td>' +
                        '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-act="edit-category" data-id="' + c.id + '">Edit</button>' +
                        '<button class="adm-btn adm-btn--sm adm-btn--danger" data-act="delete-category" data-id="' + c.id + '">Delete</button></div></td></tr>';
                }).join('') + '</tbody></table>' : '<p class="adm-empty">No categories.</p>';
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('category-new').addEventListener('click', function () { categoryModal(null); });
    function categoryModal(c) {
        var isNew = !c;
        c = c || { name: '', icon: 'img/bag.svg', image: 'img/category.svg', sortOrder: 99, isActive: true };
        openModal(isNew ? 'New category' : 'Edit category',
            '<div class="adm-form-grid">' + field('Name', 'name', c.name) + field('Icon path', 'icon', c.icon) +
            field('Image path', 'image', c.image) +
            field('Sort order', 'sortOrder', c.sortOrder, 'number') +
            '<div class="adm-check">' + checkField('Active', 'isActive', c.isActive) + '</div></div>',
            async function (data) {
                await S.api(isNew ? '/api/admin/categories' : '/api/admin/categories/' + c.id, {
                    method: isNew ? 'POST' : 'PUT',
                    body: { name: data.name, icon: data.icon, image: data.image, sortOrder: Number(data.sortOrder), isActive: !!data.isActive }
                });
                S.toast('Category saved');
                loadCategories();
                loadProducts();
            });
    }
    $('categories-table').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var c = state.categories.find(function (x) { return x.id === Number(btn.dataset.id); });
        if (btn.dataset.act === 'edit-category' && c) categoryModal(c);
        if (btn.dataset.act === 'delete-category' && confirm('Delete category "' + c.name + '"?')) {
            S.api('/api/admin/categories/' + btn.dataset.id, { method: 'DELETE' })
                .then(function () { S.toast('Category deleted'); loadCategories(); loadProducts(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });

    // ── Orders ─────────────────────────────────────────────────────────────
    var STATUSES = ['Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled'];
    function orderQuery() {
        var params = new URLSearchParams({ paged: 'true', page: String(state.orderPage), pageSize: '25' });
        var search = $('order-search').value.trim();
        var status = $('order-status').value;
        var from = $('order-from').value;
        var to = $('order-to').value;
        if (search) params.set('search', search);
        if (status) params.set('status', status);
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        return params.toString();
    }
    async function loadOrders() {
        try {
            var res = await S.api('/api/admin/orders?' + orderQuery());
            state.orders = res.items;
            state.orderPages = res.pages || 1;
            if (state.orderPage > state.orderPages) {
                state.orderPage = Math.max(1, state.orderPages);
                return loadOrders();
            }
            var ids = new Set(state.orders.map(function (o) { return o.id; }));
            state.selectedOrders.forEach(function (id) { if (!ids.has(id)) state.selectedOrders.delete(id); });
            $('orders-count').textContent = res.total + (res.total === 1 ? ' order' : ' orders') +
                ' · ' + money(res.revenue) + ' revenue';
            $('orders-table').innerHTML = orderTable(state.orders, false, true);
            renderPager('orders-pager', state.orderPage, state.orderPages, 'orders');
            updateOrdersBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    function renderPager(id, page, pages, kind) {
        var host = $(id);
        if (!host) return;
        if (pages <= 1) { host.innerHTML = ''; return; }
        host.innerHTML = '<span class="adm-pager__info">Page ' + page + ' of ' + pages + '</span>' +
            '<div class="adm-pager__actions">' +
            '<button class="adm-btn adm-btn--sm" data-pager="' + kind + '" data-page="' + (page - 1) + '"' +
            (page <= 1 ? ' disabled' : '') + '>← Previous</button>' +
            '<button class="adm-btn adm-btn--sm" data-pager="' + kind + '" data-page="' + (page + 1) + '"' +
            (page >= pages ? ' disabled' : '') + '>Next →</button></div>';
    }
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pager]');
        if (!btn) return;
        var page = Number(btn.dataset.page);
        if (btn.dataset.pager === 'orders') { state.orderPage = page; loadOrders(); }
        if (btn.dataset.pager === 'users') { state.userPage = page; loadUsers(); }
        if (btn.dataset.pager === 'products') { state.productPage = page; loadProducts(); }
        if (btn.dataset.pager === 'returns') { state.returnPage = page; loadReturns(); }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('order-filter-apply').addEventListener('click', function () {
        state.orderPage = 1;
        loadOrders();
    });
    $('order-filter-clear').addEventListener('click', function () {
        $('order-search').value = '';
        $('order-status').value = '';
        $('order-from').value = '';
        $('order-to').value = '';
        state.orderPage = 1;
        loadOrders();
    });
    ['order-search', 'order-from', 'order-to'].forEach(function (id) {
        $(id).addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { state.orderPage = 1; loadOrders(); }
        });
    });
    $('order-status').addEventListener('change', function () {
        state.orderPage = 1;
        loadOrders();
    });
    function orderTable(items, compact, selectable) {
        if (!items.length) return '<p class="adm-empty">No orders yet.</p>';
        var headSelect = selectable ? '<th><input type="checkbox" data-select-all-orders aria-label="Seleccionar todos"></th>' : '';
        return '<table class="adm-table"><thead><tr>' + headSelect + '<th>Order</th><th>Customer</th><th>Date</th>' +
            (compact ? '' : '<th>Address</th>') + '<th>Total</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
            items.map(function (o) {
                var kind = o.status === 'Delivered' ? 'ok' : o.status === 'Cancelled' ? 'bad' : o.status === 'Pending' ? 'warn' : '';
                var rowSelect = selectable ? '<td><input type="checkbox" data-select-order="' + o.id + '"' +
                    (state.selectedOrders.has(o.id) ? ' checked' : '') + ' aria-label="Seleccionar ' + esc(o.number) + '"></td>' : '';
                return '<tr>' + rowSelect + '<td><strong>' + esc(o.number) + '</strong><br><span class="adm-subtitle">' + o.items.length + ' items</span></td>' +
                    '<td>' + esc(o.customerName) + '<br><span class="adm-subtitle">' + esc(o.email) + '</span></td>' +
                    '<td>' + new Date(o.createdAt).toLocaleDateString() + '</td>' +
                    (compact ? '' : '<td>' + esc(o.address) + (o.city ? ', ' + esc(o.city) : '') + '</td>') +
                    '<td><strong>' + money(o.total) + '</strong></td>' +
                    '<td>' + (compact ? badge(o.status, kind) :
                        '<select class="adm-select" style="width:130px" data-order-status="' + o.id + '">' +
                        STATUSES.map(function (s) { return '<option' + (s === o.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
                        '</select>') + '</td>' +
                    '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-act="order-detail" data-id="' + o.id + '">Details</button>' +
                    (compact ? '' : '<button class="adm-btn adm-btn--sm adm-btn--danger" data-act="delete-order" data-id="' + o.id + '">Delete</button>') + '</div></td></tr>';
            }).join('') + '</tbody></table>';
    }
    function updateOrdersBulk() {
        var n = state.selectedOrders.size;
        $('orders-bulk').hidden = n === 0;
        $('orders-bulk-count').textContent = n + (n === 1 ? ' pedido seleccionado' : ' pedidos seleccionados');
        var all = $('orders-table').querySelector('[data-select-all-orders]');
        var boxes = $('orders-table').querySelectorAll('[data-select-order]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    $('orders-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-orders]');
        if (all) {
            $('orders-table').querySelectorAll('[data-select-order]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedOrders.add(Number(box.dataset.selectOrder));
                else state.selectedOrders.delete(Number(box.dataset.selectOrder));
            });
            updateOrdersBulk();
            return;
        }
        var pick = e.target.closest('[data-select-order]');
        if (pick) {
            var id = Number(pick.dataset.selectOrder);
            if (pick.checked) state.selectedOrders.add(id);
            else state.selectedOrders.delete(id);
            updateOrdersBulk();
        }
    });
    $('orders-bulk-apply').addEventListener('click', async function () {
        var ids = Array.from(state.selectedOrders);
        if (!ids.length) return;
        var status = $('orders-bulk-status').value;
        var btn = this;
        btn.disabled = true;
        try {
            var res = await S.api('/api/admin/orders/bulk-status', { method: 'POST', body: { ids: ids, status: status } });
            S.toast(res.updated + ' pedidos → ' + res.status);
            state.selectedOrders.clear();
            loadOrders();
            loadDashboard();
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });
    $('orders-bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selectedOrders);
        if (!ids.length) return;
        if (!confirm('¿Eliminar ' + ids.length + (ids.length === 1 ? ' pedido seleccionado' : ' pedidos seleccionados') + '? Esta acción no se puede deshacer.')) return;
        var btn = this;
        btn.disabled = true;
        try {
            var res = await S.api('/api/admin/orders/bulk-delete', { method: 'POST', body: { ids: ids } });
            state.selectedOrders.clear();
            S.toast(res.deleted + ' pedidos eliminados');
            loadOrders();
            loadDashboard();
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });
    document.addEventListener('change', function (e) {
        var sel = e.target.closest('[data-order-status]');
        if (!sel) return;
        S.api('/api/admin/orders/' + sel.dataset.orderStatus + '/status', {
            method: 'PATCH', body: { status: sel.value }
        }).then(function () { S.toast('Order status updated'); loadOrders(); loadDashboard(); })
          .catch(function (err) { S.toast(err.message, 'error'); });
    });
    document.addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-act="order-detail"], [data-act="delete-order"]');
        if (!btn) return;
        var o = state.orders.find(function (x) { return x.id === Number(btn.dataset.id); });
        if (!o) {
            try { o = await S.api('/api/admin/orders/' + btn.dataset.id); }
            catch (err) { S.toast(err.message, 'error'); return; }
        }
        if (btn.dataset.act === 'order-detail') {
            var timeline = (o.events || []).length
                ? '<div class="adm-order-timeline"><div class="adm-subtitle"><strong>Timeline</strong></div>' +
                  o.events.map(function (ev) {
                      return '<div class="adm-order-timeline__row"><span class="adm-order-timeline__dot"></span><div>' +
                          '<strong>' + esc(ev.status) + '</strong> <span class="adm-subtitle">' +
                          new Date(ev.createdAt).toLocaleString() + ' · ' + esc(ev.actor) + '</span>' +
                          (ev.note ? '<div class="adm-subtitle">' + esc(ev.note) + '</div>' : '') +
                          '</div></div>';
                  }).join('') + '</div>'
                : '';
            openModal('Order ' + o.number,
                '<p class="adm-subtitle">' + esc(o.customerName) + ' · ' + esc(o.email) + ' · ' + new Date(o.createdAt).toLocaleString() + '</p>' +
                '<p class="adm-subtitle">' + esc(o.address) + (o.city ? ', ' + esc(o.city) : '') + ' ' + esc(o.zip) +
                (o.country ? ', ' + esc(o.country) : '') + (o.phone ? ' · ' + esc(o.phone) : '') +
                ' · ' + esc(o.paymentMethod) + '</p>' +
                (o.customerNote ? '<p class="adm-subtitle">Customer note: ' + esc(o.customerNote) + '</p>' : '') +
                (o.trackingNumber ? '<p class="adm-subtitle">Tracking: ' + esc(o.carrier ? o.carrier + ' · ' : '') + esc(o.trackingNumber) + '</p>' : '') +
                '<div class="adm-order-items">' + o.items.map(function (i) {
                    return '<div>' + i.quantity + ' × ' + esc(i.productName) + ' — ' + money(i.unitPrice * i.quantity) + '</div>';
                }).join('') +
                '<div style="margin-top:8px;display:flex;justify-content:space-between"><span>Envío ' + money(o.shipping) + ' · Impuestos ' + money(o.tax) +
                (o.discount > 0 ? ' · Descuento −' + money(o.discount) : '') + '</span><strong>Total: ' + money(o.total) + '</strong></div></div>' +
                '<div class="adm-order-tracking">' + field('Carrier', 'carrier', o.carrier) +
                field('Tracking number', 'trackingNumber', o.trackingNumber) + '</div>' +
                ((o.returns || []).length
                    ? '<div class="adm-order-items" style="margin-top:12px"><div class="adm-subtitle"><strong>Returns</strong></div>' +
                      o.returns.map(function (r) {
                          return '<div>' + esc(r.status) + ' · ' + money(r.refundAmount) +
                              ' · ' + new Date(r.createdAt).toLocaleDateString() + '</div>';
                      }).join('') + '</div>'
                    : '') +
                '<div class="adm-row-actions" style="margin-top:12px"><button type="button" class="adm-btn adm-btn--sm" data-invoice-order="' + o.id + '">🖨 Invoice</button></div>' +
                '<label class="adm-field adm-field--wide" style="margin-top:14px">Internal note (not visible to the customer)' +
                '<textarea class="adm-textarea" name="adminNote" maxlength="1000">' + esc(o.adminNote || '') + '</textarea></label>' +
                timeline,
                async function (data) {
                    await S.api('/api/admin/orders/' + o.id + '/tracking', {
                        method: 'PATCH',
                        body: { carrier: data.carrier, trackingNumber: data.trackingNumber }
                    });
                    if ((data.adminNote || '') !== (o.adminNote || '')) {
                        await S.api('/api/admin/orders/' + o.id + '/notes', {
                            method: 'PATCH', body: { adminNote: data.adminNote }
                        });
                    }
                    S.toast('Order saved');
                    loadOrders();
                },
                'Save order');
        }
        if (btn.dataset.act === 'delete-order' && confirm('Delete order ' + o.number + '?')) {
            S.api('/api/admin/orders/' + o.id, { method: 'DELETE' })
                .then(function () { S.toast('Order deleted'); loadOrders(); loadDashboard(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });

    // ── Returns & refunds ──────────────────────────────────────────────────
    function returnQuery() {
        var params = new URLSearchParams({
            paged: 'true', page: String(state.returnPage), pageSize: '25'
        });
        var status = $('return-status').value;
        var search = $('return-search').value.trim();
        if (status) params.set('status', status);
        if (search) params.set('search', search);
        return params.toString();
    }
    function returnBadge(status) {
        var kind = status === 'Refunded' || status === 'Approved' ? 'ok'
            : status === 'Rejected' || status === 'Cancelled' ? 'bad'
            : 'warn';
        return badge(status, kind);
    }
    function returnTable(items) {
        if (!items.length) return '<p class="adm-empty">No return requests match these filters.</p>';
        return '<table class="adm-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th>' +
            '<th>Refund</th><th>Status</th><th>Requested</th><th>Actions</th></tr></thead><tbody>' +
            items.map(function (r) {
                var names = (r.items || []).map(function (i) {
                    return i.quantity + ' × ' + i.productName;
                }).join(', ');
                return '<tr><td><strong>' + esc(r.orderNumber) + '</strong><br><span class="adm-subtitle">' +
                    esc(r.orderStatus) + '</span></td>' +
                    '<td>' + esc(r.customerName) + '<br><span class="adm-subtitle">' + esc(r.email) + '</span></td>' +
                    '<td><span class="adm-subtitle">' + esc(names) + '</span></td>' +
                    '<td><strong>' + money(r.refundAmount) + '</strong></td>' +
                    '<td>' + returnBadge(r.status) + '</td>' +
                    '<td>' + new Date(r.createdAt).toLocaleDateString() + '</td>' +
                    '<td><button class="adm-btn adm-btn--sm" data-return-id="' + r.id + '">Open</button></td></tr>';
            }).join('') + '</tbody></table>';
    }
    async function loadReturns() {
        try {
            var res = await S.api('/api/admin/returns?' + returnQuery());
            state.returns = res.items || [];
            state.returnPages = res.pages || 1;
            if (state.returnPage > state.returnPages) {
                state.returnPage = Math.max(1, state.returnPages);
                return loadReturns();
            }
            var pending = (res.counts && (res.counts.requested || res.counts.Requested)) || 0;
            $('returns-count').textContent = res.total + (res.total === 1 ? ' request' : ' requests') +
                ' · ' + pending + ' pending · ' + money(res.refundedTotal) + ' refunded';
            $('returns-table').innerHTML = returnTable(state.returns);
            renderPager('returns-pager', state.returnPage, state.returnPages, 'returns');
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('return-refresh').addEventListener('click', function () { state.returnPage = 1; loadReturns(); });
    $('return-status').addEventListener('change', function () { state.returnPage = 1; loadReturns(); });
    $('return-search').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { state.returnPage = 1; loadReturns(); }
    });
    document.addEventListener('click', async function (e) {
        var open = e.target.closest('[data-return-id]:not([data-return-action])');
        var act = e.target.closest('[data-return-action]');
        if (open) {
            try {
                var r = await S.api('/api/admin/returns/' + open.dataset.returnId);
                var canApprove = r.status === 'Requested';
                var canReject = r.status === 'Requested' || r.status === 'Approved';
                var canRefund = r.status === 'Requested' || r.status === 'Approved';
                openModal('Return · ' + r.orderNumber,
                    '<p class="adm-subtitle">' + esc(r.customerName) + ' · ' + esc(r.email) +
                    ' · order ' + esc(r.orderStatus) + ' · ' + new Date(r.createdAt).toLocaleString() + '</p>' +
                    '<div class="adm-user-stats">' +
                    '<div><strong>' + money(r.refundAmount) + '</strong><span class="adm-subtitle">Estimated refund</span></div>' +
                    '<div><strong>' + esc(r.status) + '</strong><span class="adm-subtitle">Return status</span></div></div>' +
                    '<div class="adm-order-items">' + (r.items || []).map(function (i) {
                        return '<div>' + i.quantity + ' × ' + esc(i.productName) + ' — ' + money(i.unitPrice * i.quantity) + '</div>';
                    }).join('') + '</div>' +
                    '<p class="adm-subtitle" style="margin-top:14px"><strong>Reason:</strong><br>' + esc(r.reason) + '</p>' +
                    '<label class="adm-field adm-field--wide" style="margin-top:12px">Internal note (not visible to the customer)' +
                    '<textarea class="adm-textarea" name="adminNote" maxlength="1000">' + esc(r.adminNote || '') + '</textarea></label>' +
                    '<div class="adm-row-actions" style="margin-top:14px">' +
                    (canApprove ? '<button type="button" class="adm-btn adm-btn--sm" data-return-action="Approved" data-return-id="' + r.id + '">Approve</button>' : '') +
                    (canReject ? '<button type="button" class="adm-btn adm-btn--sm adm-btn--danger" data-return-action="Rejected" data-return-id="' + r.id + '">Reject</button>' : '') +
                    (canRefund ? '<button type="button" class="adm-btn adm-btn--primary adm-btn--sm" data-return-action="Refunded" data-return-id="' + r.id + '">Mark refunded</button>' : '') +
                    '</div>',
                    null);
            } catch (err) { S.toast(err.message, 'error'); }
            return;
        }
        if (!act) return;
        var action = act.dataset.returnAction;
        if (action === 'Refunded' && !confirm('Mark this return as refunded? Stock will be restored.')) return;
        if (action === 'Rejected' && !confirm('Reject this return request?')) return;
        act.disabled = true;
        try {
            var noteEl = $('adm-modal-form').querySelector('[name="adminNote"]');
            await S.api('/api/admin/returns/' + act.dataset.returnId, {
                method: 'PATCH',
                body: { status: action, adminNote: noteEl ? noteEl.value : undefined }
            });
            closeModal();
            S.toast('Return updated');
            loadReturns();
            loadDashboard();
        } catch (err) {
            S.toast(err.message, 'error');
            act.disabled = false;
        }
    });


    function updateMessagesBulk() {
        var n = state.selectedMessages.size;
        $('messages-bulk').hidden = n === 0;
        $('messages-bulk-count').textContent = n + (n === 1 ? ' message selected' : ' messages selected');
        var all = $('messages-table').querySelector('[data-select-all-messages]');
        var boxes = $('messages-table').querySelectorAll('[data-select-message]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    async function loadMessages() {
        try {
            var query = [];
            var status = $('message-status').value;
            var search = $('message-search').value.trim();
            if (status) query.push('status=' + encodeURIComponent(status));
            if (search) query.push('search=' + encodeURIComponent(search));
            state.messages = await S.api('/api/admin/messages' + (query.length ? '?' + query.join('&') : ''));
            var ids = new Set(state.messages.map(function (m) { return m.id; }));
            state.selectedMessages.forEach(function (id) { if (!ids.has(id)) state.selectedMessages.delete(id); });
            $('messages-count').textContent = state.messages.length + (state.messages.length === 1 ? ' message' : ' messages');
            $('messages-table').innerHTML = state.messages.length
                ? '<table class="adm-table"><thead><tr><th><input type="checkbox" data-select-all-messages aria-label="Select all"></th>' +
                  '<th>From</th><th>Subject</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
                  state.messages.map(function (m) {
                      return '<tr><td><input type="checkbox" data-select-message="' + m.id + '"' +
                          (state.selectedMessages.has(m.id) ? ' checked' : '') + ' aria-label="Select message"></td>' +
                          '<td><strong>' + esc(m.name) + '</strong><br><span class="adm-subtitle">' + esc(m.email) + '</span></td>' +
                          '<td>' + esc(m.subject) + '</td>' +
                          '<td>' + new Date(m.createdAt).toLocaleString() + '</td>' +
                          '<td>' + (m.repliedAt ? badge('Replied', 'ok') : badge(m.isRead ? 'Read' : 'Unread', m.isRead ? 'ok' : 'warn')) + '</td>' +
                          '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-act="message-view" data-id="' + m.id + '">Open</button>' +
                          '<button class="adm-btn adm-btn--sm" data-act="message-reply" data-id="' + m.id + '">Reply</button>' +
                          '<button class="adm-btn adm-btn--sm" data-act="message-toggle" data-id="' + m.id + '">' + (m.isRead ? 'Mark unread' : 'Mark read') + '</button>' +
                          '<button class="adm-btn adm-btn--sm adm-btn--danger" data-act="message-delete" data-id="' + m.id + '">Delete</button></div></td></tr>';
                  }).join('') + '</tbody></table>'
                : '<p class="adm-empty">No messages in this view.</p>';
            updateMessagesBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('message-status').addEventListener('change', loadMessages);
    $('message-refresh').addEventListener('click', loadMessages);
    $('message-search').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadMessages(); });
    $('messages-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-messages]');
        if (all) {
            $('messages-table').querySelectorAll('[data-select-message]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedMessages.add(Number(box.dataset.selectMessage));
                else state.selectedMessages.delete(Number(box.dataset.selectMessage));
            });
            updateMessagesBulk();
            return;
        }
        var pick = e.target.closest('[data-select-message]');
        if (pick) {
            var id = Number(pick.dataset.selectMessage);
            if (pick.checked) state.selectedMessages.add(id);
            else state.selectedMessages.delete(id);
            updateMessagesBulk();
        }
    });
    $('messages-bulk-read').addEventListener('click', async function () {
        var ids = Array.from(state.selectedMessages);
        if (!ids.length) return;
        this.disabled = true;
        try {
            for (var i = 0; i < ids.length; i++)
                await S.api('/api/admin/messages/' + ids[i], { method: 'PATCH', body: { isRead: true } });
            state.selectedMessages.clear();
            S.toast('Messages marked as read');
            loadMessages();
        } catch (err) { S.toast(err.message, 'error'); }
        this.disabled = false;
    });
    $('messages-bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selectedMessages);
        if (!ids.length) return;
        if (!confirm('Delete ' + ids.length + (ids.length === 1 ? ' message?' : ' messages?'))) return;
        this.disabled = true;
        try {
            await S.api('/api/admin/messages/bulk-delete', { method: 'POST', body: { ids: ids } });
            state.selectedMessages.clear();
            S.toast('Messages deleted');
            loadMessages();
        } catch (err) { S.toast(err.message, 'error'); }
        this.disabled = false;
    });
    document.addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-act="message-view"], [data-act="message-reply"], [data-act="message-toggle"], [data-act="message-delete"]');
        if (!btn) return;
        var m = state.messages.find(function (x) { return x.id === Number(btn.dataset.id); });
        if (!m) return;
        if (btn.dataset.act === 'message-view') {
            if (!m.isRead) {
                try {
                    await S.api('/api/admin/messages/' + m.id, { method: 'PATCH', body: { isRead: true } });
                    m.isRead = true;
                } catch (err) { /* keep the message visible anyway */ }
            }
            openModal('Message · ' + m.subject,
                '<p class="adm-subtitle">' + esc(m.name) + ' &lt;' + esc(m.email) + '&gt; · ' +
                new Date(m.createdAt).toLocaleString() + '</p>' +
                '<div class="adm-message-body">' + esc(m.body) + '</div>' +
                (m.reply
                    ? '<div class="adm-subtitle" style="margin-top:14px"><strong>Your reply · ' +
                      new Date(m.repliedAt).toLocaleString() + '</strong></div><div class="adm-reply">' +
                      esc(m.reply) + '</div>'
                    : '') +
                '<div class="adm-row-actions" style="margin-top:14px">' +
                '<button type="button" class="adm-btn adm-btn--sm" data-act="message-reply" data-id="' + m.id + '">✉ Reply</button>' +
                '<a class="adm-link" href="mailto:' + esc(m.email) +
                '?subject=' + encodeURIComponent('Re: ' + m.subject) + '">Open in email client ↗</a></div>',
                null);
            loadMessages();
        }
        if (btn.dataset.act === 'message-reply') {
            closeModal();
            openModal('Reply to ' + m.name,
                '<p class="adm-subtitle">' + esc(m.email) + ' · ' + esc(m.subject) + '</p>' +
                '<div class="adm-message-body">' + esc(m.body) + '</div>' +
                '<label class="adm-field adm-field--wide" style="margin-top:14px">Your reply' +
                '<textarea class="adm-textarea" name="body" maxlength="4000" required></textarea></label>',
                async function (data) {
                    await S.api('/api/admin/messages/' + m.id + '/reply', {
                        method: 'POST', body: { body: data.body }
                    });
                    S.toast('Reply sent');
                    loadMessages();
                }, 'Send reply');
        }
        if (btn.dataset.act === 'message-toggle') {
            try {
                await S.api('/api/admin/messages/' + m.id, { method: 'PATCH', body: { isRead: !m.isRead } });
                loadMessages();
            } catch (err) { S.toast(err.message, 'error'); }
        }
        if (btn.dataset.act === 'message-delete') {
            if (!confirm('Delete this message?')) return;
            try {
                await S.api('/api/admin/messages/' + m.id, { method: 'DELETE' });
                state.selectedMessages.delete(m.id);
                S.toast('Message deleted');
                loadMessages();
            } catch (err) { S.toast(err.message, 'error'); }
        }
    });

    // ── Stock alerts ───────────────────────────────────────────────────────
    function updateAlertsBulk() {
        var n = state.selectedAlerts.size;
        $('stock-alerts-bulk').hidden = n === 0;
        $('stock-alerts-bulk-count').textContent = n + (n === 1 ? ' alert selected' : ' alerts selected');
        var all = $('stock-alerts-table').querySelector('[data-select-all-alerts]');
        var boxes = $('stock-alerts-table').querySelectorAll('[data-select-alert]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    async function loadStockAlerts() {
        try {
            var status = $('stock-alert-status').value;
            state.stockAlerts = await S.api('/api/admin/stock-notifications' +
                (status ? '?status=' + encodeURIComponent(status) : ''));
            var ids = new Set(state.stockAlerts.map(function (a) { return a.id; }));
            state.selectedAlerts.forEach(function (id) { if (!ids.has(id)) state.selectedAlerts.delete(id); });
            $('stock-alerts-count').textContent = state.stockAlerts.length +
                (state.stockAlerts.length === 1 ? ' alert' : ' alerts');
            $('stock-alerts-table').innerHTML = state.stockAlerts.length
                ? '<table class="adm-table"><thead><tr><th><input type="checkbox" data-select-all-alerts aria-label="Select all"></th>' +
                  '<th>Product</th><th>Email</th><th>Requested</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
                  state.stockAlerts.map(function (a) {
                      return '<tr><td><input type="checkbox" data-select-alert="' + a.id + '"' +
                          (state.selectedAlerts.has(a.id) ? ' checked' : '') + ' aria-label="Select alert"></td>' +
                          '<td><strong>' + esc(a.productName) + '</strong></td>' +
                          '<td>' + esc(a.email) + '</td>' +
                          '<td>' + new Date(a.createdAt).toLocaleString() + '</td>' +
                          '<td>' + (a.notifiedAt ? badge('Notified', 'ok') : badge('Waiting', 'warn')) + '</td>' +
                          '<td><button class="adm-btn adm-btn--sm adm-btn--danger" data-act="alert-delete" data-id="' + a.id + '">Delete</button></td></tr>';
                  }).join('') + '</tbody></table>'
                : '<p class="adm-empty">No stock alerts in this view.</p>';
            updateAlertsBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('stock-alert-status').addEventListener('change', loadStockAlerts);
    $('stock-alert-refresh').addEventListener('click', loadStockAlerts);
    $('stock-alerts-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-alerts]');
        if (all) {
            $('stock-alerts-table').querySelectorAll('[data-select-alert]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedAlerts.add(Number(box.dataset.selectAlert));
                else state.selectedAlerts.delete(Number(box.dataset.selectAlert));
            });
            updateAlertsBulk();
            return;
        }
        var pick = e.target.closest('[data-select-alert]');
        if (pick) {
            var id = Number(pick.dataset.selectAlert);
            if (pick.checked) state.selectedAlerts.add(id);
            else state.selectedAlerts.delete(id);
            updateAlertsBulk();
        }
    });
    $('stock-alerts-bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selectedAlerts);
        if (!ids.length) return;
        if (!confirm('Delete ' + ids.length + (ids.length === 1 ? ' alert?' : ' alerts?'))) return;
        this.disabled = true;
        try {
            await S.api('/api/admin/stock-notifications/bulk-delete', { method: 'POST', body: { ids: ids } });
            state.selectedAlerts.clear();
            S.toast('Alerts deleted');
            loadStockAlerts();
        } catch (err) { S.toast(err.message, 'error'); }
        this.disabled = false;
    });
    $('stock-alerts-table').addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-act="alert-delete"]');
        if (!btn) return;
        if (!confirm('Delete this alert?')) return;
        try {
            await S.api('/api/admin/stock-notifications/' + btn.dataset.id, { method: 'DELETE' });
            state.selectedAlerts.delete(Number(btn.dataset.id));
            S.toast('Alert deleted');
            loadStockAlerts();
        } catch (err) { S.toast(err.message, 'error'); }
    });

    // ── Users ──────────────────────────────────────────────────────────────
    function userQuery() {
        var params = new URLSearchParams({ paged: 'true', page: String(state.userPage), pageSize: '25' });
        var search = $('user-search').value.trim();
        var role = $('user-role').value;
        var status = $('user-status').value;
        if (search) params.set('search', search);
        if (role) params.set('role', role);
        if (status) params.set('status', status);
        return params.toString();
    }
    async function loadUsers() {
        try {
            var res = await S.api('/api/admin/users?' + userQuery());
            state.users = res.items;
            state.userPages = res.pages || 1;
            if (state.userPage > state.userPages) {
                state.userPage = Math.max(1, state.userPages);
                return loadUsers();
            }
            var ids = new Set(state.users.map(function (u) { return u.id; }));
            state.selectedUsers.forEach(function (id) { if (!ids.has(id)) state.selectedUsers.delete(id); });
            $('users-count').textContent = res.total + (res.total === 1 ? ' account' : ' accounts') +
                ' · ' + res.counts.admins + ' admins · ' + res.counts.disabled + ' disabled';
            $('users-table').innerHTML = '<table class="adm-table"><thead><tr><th><input type="checkbox" data-select-all-users aria-label="Seleccionar todos"></th><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead><tbody>' +
                state.users.map(function (u) {
                    return '<tr><td><input type="checkbox" data-select-user="' + u.id + '"' +
                        (state.selectedUsers.has(u.id) ? ' checked' : '') + ' aria-label="Seleccionar ' + esc(u.email) + '"></td>' +
                        '<td><strong>' + esc(u.name) + '</strong></td><td>' + esc(u.email) + '</td>' +
                        '<td><select class="adm-select" style="width:120px" data-user-role="' + u.id + '">' +
                        ['Customer', 'Admin'].map(function (r) { return '<option' + (r === u.role ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></td>' +
                        '<td>' + badge(u.isActive ? 'Active' : 'Disabled', u.isActive ? 'ok' : 'bad') +
                        (u.emailVerified ? '' : ' ' + badge('Unverified', 'warn')) + '</td>' +
                        '<td>' + new Date(u.createdAt).toLocaleDateString() + '</td>' +
                        '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-act="user-detail" data-id="' + u.id + '">Details</button>' +
                        '<button class="adm-btn adm-btn--sm" data-act="toggle-user" data-id="' + u.id + '" data-active="' + u.isActive + '">' + (u.isActive ? 'Disable' : 'Enable') + '</button>' +
                        '<button class="adm-btn adm-btn--sm adm-btn--danger" data-act="delete-user" data-id="' + u.id + '">Delete</button></div></td></tr>';
                }).join('') + '</tbody></table>';
            renderPager('users-pager', state.userPage, state.userPages, 'users');
            updateUsersBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('user-filter-apply').addEventListener('click', function () {
        state.userPage = 1;
        loadUsers();
    });
    $('user-filter-clear').addEventListener('click', function () {
        $('user-search').value = '';
        $('user-role').value = '';
        $('user-status').value = '';
        state.userPage = 1;
        loadUsers();
    });
    $('user-search').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { state.userPage = 1; loadUsers(); }
    });
    function updateUsersBulk() {
        var n = state.selectedUsers.size;
        $('users-bulk').hidden = n === 0;
        $('users-bulk-count').textContent = n + (n === 1 ? ' usuario seleccionado' : ' usuarios seleccionados');
        var all = $('users-table').querySelector('[data-select-all-users]');
        var boxes = $('users-table').querySelectorAll('[data-select-user]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    $('users-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-users]');
        if (all) {
            $('users-table').querySelectorAll('[data-select-user]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedUsers.add(Number(box.dataset.selectUser));
                else state.selectedUsers.delete(Number(box.dataset.selectUser));
            });
            updateUsersBulk();
            return;
        }
        var pick = e.target.closest('[data-select-user]');
        if (pick) {
            var id = Number(pick.dataset.selectUser);
            if (pick.checked) state.selectedUsers.add(id);
            else state.selectedUsers.delete(id);
            updateUsersBulk();
        }
    });
    async function bulkUsers(action, status) {
        var ids = Array.from(state.selectedUsers);
        if (!ids.length) return;
        if (action === 'delete' &&
            !confirm('¿Eliminar ' + ids.length + (ids.length === 1 ? ' usuario seleccionado' : ' usuarios seleccionados') + '?')) return;
        try {
            var path = action === 'delete' ? '/api/admin/users/bulk-delete' : '/api/admin/users/bulk-active';
            var body = action === 'delete' ? { ids: ids } : { ids: ids, status: status };
            var res = await S.api(path, { method: 'POST', body: body });
            state.selectedUsers.clear();
            S.toast(action === 'delete' ? res.deleted + ' usuarios eliminados' : res.updated + ' usuarios actualizados');
            loadUsers();
        } catch (err) { S.toast(err.message, 'error'); }
    }
    $('users-bulk-enable').addEventListener('click', function () { bulkUsers('active', 'active'); });
    $('users-bulk-disable').addEventListener('click', function () { bulkUsers('active', 'inactive'); });
    $('users-bulk-delete').addEventListener('click', function () { bulkUsers('delete'); });
    $('user-new').addEventListener('click', function () {
        openModal('New user',
            '<div class="adm-form-grid">' + field('Name', 'name', '') + field('Email', 'email', '', 'email') +
            field('Password', 'password', '', 'password') + '</div>',
            async function (data) {
                await S.api('/api/admin/users', { method: 'POST', body: data });
                S.toast('User created');
                loadUsers();
            }, 'Create');
    });
    $('users-table').addEventListener('change', function (e) {
        var sel = e.target.closest('[data-user-role]');
        if (!sel) return;
        S.api('/api/admin/users/' + sel.dataset.userRole + '/role', {
            method: 'PATCH', body: { role: sel.value }
        }).then(function () { S.toast('Role updated'); loadUsers(); })
          .catch(function (err) { S.toast(err.message, 'error'); loadUsers(); });
    });
    $('users-table').addEventListener('click', async function (e) {
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var id = btn.dataset.id;
        if (btn.dataset.act === 'user-detail') {
            try {
                var data = await S.api('/api/admin/users/' + id);
                openModal('User · ' + data.user.name,
                    '<p class="adm-subtitle">' + esc(data.user.email) + ' · ' + esc(data.user.role) +
                    ' · joined ' + new Date(data.user.createdAt).toLocaleDateString() + '</p>' +
                    '<div class="adm-user-stats">' +
                    '<div><strong>' + data.ordersCount + '</strong><span class="adm-subtitle">Orders</span></div>' +
                    '<div><strong>' + money(data.totalSpent) + '</strong><span class="adm-subtitle">Lifetime spend</span></div>' +
                    '<div><strong>' + (data.lastOrderAt ? new Date(data.lastOrderAt).toLocaleDateString() : '—') +
                    '</strong><span class="adm-subtitle">Last order</span></div></div>' +
                    (data.addresses.length
                        ? '<div class="adm-subtitle"><strong>Saved addresses</strong><br>' +
                          data.addresses.map(function (a) {
                              return esc(a.label) + ': ' + esc(a.line1) + (a.city ? ', ' + esc(a.city) : '') +
                                  (a.country ? ', ' + esc(a.country) : '') + (a.phone ? ' · ' + esc(a.phone) : '');
                          }).join('<br>') + '</div>'
                        : '') +
                    '<div class="adm-section__title" style="margin-top:18px;font-size:.92rem">Recent orders</div>' +
                    (data.orders.length ? orderTable(data.orders, true) : '<p class="adm-empty">No orders yet.</p>'),
                    null);
            } catch (err) { S.toast(err.message, 'error'); }
            return;
        }
        if (btn.dataset.act === 'toggle-user') {
            var status = btn.dataset.active === 'true' ? 'inactive' : 'active';
            S.api('/api/admin/users/' + id + '/active', { method: 'PATCH', body: { status: status } })
                .then(function () { S.toast('User updated'); loadUsers(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
        if (btn.dataset.act === 'delete-user' && confirm('Delete this user?')) {
            S.api('/api/admin/users/' + id, { method: 'DELETE' })
                .then(function () { S.toast('User deleted'); loadUsers(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });

    // ── Site content ───────────────────────────────────────────────────────
    async function loadSiteForm() {
        try {
            var site = await S.api('/api/admin/site');
            state.site = site;
            var form = $('site-form');
            Object.keys(site).forEach(function (key) {
                if (form.elements[key]) form.elements[key].value = site[key];
            });
            if (form.elements.taxRate)
                form.elements.taxRate.value = Math.round((site.taxRate || 0) * 10000) / 100;
            ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD'].forEach(function (code) {
                var input = form.elements['rate' + code];
                if (input && site.rates) input.value = site.rates[code.toLowerCase()] || '';
            });
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('site-form').addEventListener('submit', async function (e) {
        e.preventDefault();
        var form = e.target;
        var data = {};
        new FormData(form).forEach(function (v, k) { data[k] = v; });
        ['freeShippingThreshold', 'shippingFee'].forEach(function (k) {
            if (data[k] !== undefined) data[k] = Number(data[k]) || 0;
        });
        if (data.taxRate !== undefined) data.taxRate = (Number(data.taxRate) || 0) / 100;
        var rates = {};
        ['EUR', 'GBP', 'JPY', 'CAD', 'AUD'].forEach(function (code) {
            var value = Number(data['rate' + code]);
            if (value > 0) rates[code] = value;
            delete data['rate' + code];
        });
        if (Object.keys(rates).length) data.rates = rates;
        try {
            await S.api('/api/admin/site', { method: 'PUT', body: data });
            S.toast('Site content saved');
        } catch (err) { S.toast(err.message, 'error'); }
    });

    // ── Coupons ────────────────────────────────────────────────────────────
    async function loadCoupons() {
        try {
            state.coupons = await S.api('/api/admin/coupons');
            $('coupons-table').innerHTML = state.coupons.length ?
                '<table class="adm-table"><thead><tr><th>Code</th><th>Discount</th><th>Min subtotal</th>' +
                '<th>Expires</th><th>Uses</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
                state.coupons.map(function (c) {
                    var uses = c.usedCount + (c.maxUses > 0 ? ' / ' + c.maxUses : '');
                    return '<tr><td><strong>' + esc(c.code) + '</strong></td>' +
                        '<td>' + (c.freeShipping ? 'Free shipping' : c.percent > 0 ? c.percent + '%' : money(c.amount)) + '</td>' +
                        '<td>' + money(c.minSubtotal) + '</td>' +
                        '<td>' + (c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : '—') + '</td>' +
                        '<td>' + uses + '</td>' +
                        '<td>' + badge(c.isActive ? 'Active' : 'Disabled', c.isActive ? 'ok' : 'bad') + '</td>' +
                        '<td><div class="adm-row-actions"><button class="adm-btn adm-btn--sm" data-coupon="' + c.id + '">Edit</button>' +
                        '<button class="adm-btn adm-btn--sm adm-btn--danger" data-coupon-del="' + c.id + '">Delete</button></div></td></tr>';
                }).join('') + '</tbody></table>' : '<p class="adm-empty">No coupons yet.</p>';
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('coupon-new').addEventListener('click', function () { couponModal(null); });
    $('coupons-table').addEventListener('click', function (e) {
        var edit = e.target.closest('[data-coupon]');
        if (edit) {
            var coupon = state.coupons.find(function (c) { return c.id === Number(edit.dataset.coupon); });
            if (coupon) couponModal(coupon);
            return;
        }
        var del = e.target.closest('[data-coupon-del]');
        if (del && window.confirm('Delete this coupon?')) {
            S.api('/api/admin/coupons/' + del.dataset.couponDel, { method: 'DELETE' })
                .then(function () { S.toast('Coupon deleted'); loadCoupons(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });
    function couponModal(c) {
        var isNew = !c;
        c = c || { code: '', percent: 0, amount: 0, minSubtotal: 0, freeShipping: false, expiresAt: null, isActive: true, maxUses: 0 };
        var expires = c.expiresAt ? new Date(c.expiresAt).toISOString().slice(0, 10) : '';
        openModal(isNew ? 'New coupon' : 'Edit coupon',
            '<div class="adm-form-grid">' +
            field('Code', 'code', c.code) +
            field('Percent off (%)', 'percent', c.percent, 'number') +
            field('Fixed amount off ($)', 'amount', c.amount, 'number') +
            field('Minimum subtotal ($)', 'minSubtotal', c.minSubtotal, 'number') +
            field('Expires on (optional)', 'expiresAt', expires, 'date') +
            field('Max uses (0 = unlimited)', 'maxUses', c.maxUses, 'number') +
            '<div class="adm-field adm-field--wide">' + checkField('Free shipping', 'freeShipping', c.freeShipping) + '</div>' +
            '<div class="adm-field adm-field--wide">' + checkField('Active', 'isActive', c.isActive) + '</div>' +
            '</div>',
            async function (data) {
                var payload = {
                    code: (data.code || '').trim().toUpperCase(),
                    percent: Number(data.percent) || 0,
                    amount: Number(data.amount) || 0,
                    minSubtotal: Number(data.minSubtotal) || 0,
                    freeShipping: data.freeShipping === true,
                    expiresAt: data.expiresAt ? new Date(data.expiresAt + 'T23:59:59Z').toISOString() : null,
                    isActive: data.isActive === true,
                    maxUses: parseInt(data.maxUses, 10) || 0
                };
                if (isNew) await S.api('/api/admin/coupons', { method: 'POST', body: payload });
                else await S.api('/api/admin/coupons/' + c.id, { method: 'PUT', body: payload });
                S.toast(isNew ? 'Coupon created' : 'Coupon updated');
                loadCoupons();
            });
    }

    // ── Reviews ────────────────────────────────────────────────────────────
    async function loadReviews() {
        try {
            var params = new URLSearchParams();
            var status = $('review-status').value;
            var search = $('review-search').value.trim();
            if (status) params.set('status', status);
            if (search) params.set('search', search);
            var list = await S.api('/api/admin/reviews?' + params.toString());
            state.reviews = list;
            var ids = new Set(list.map(function (r) { return r.id; }));
            state.selectedReviews.forEach(function (id) {
                if (!ids.has(id)) state.selectedReviews.delete(id);
            });
            var pending = list.filter(function (r) { return !r.isApproved && !r.moderatedAt; }).length;
            $('reviews-count').textContent = list.length + (list.length === 1 ? ' review' : ' reviews') +
                ' · ' + pending + ' pending';
            $('reviews-table').innerHTML = list.length ?
                '<table class="adm-table"><thead><tr><th><input type="checkbox" data-select-all-reviews aria-label="Seleccionar todas"></th>' +
                '<th>Product</th><th>Author</th><th>Rating</th><th>Review</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead><tbody>' +
                list.map(function (r) {
                    var stars = '★'.repeat(Math.max(0, Math.min(5, r.rating))) + '☆'.repeat(5 - Math.max(0, Math.min(5, r.rating)));
                    var excerpt = r.body.length > 110 ? r.body.slice(0, 110) + '…' : r.body;
                    var stateLabel = r.isApproved ? 'Approved' : (r.moderatedAt ? 'Rejected' : 'Pending');
                    var stateKind = r.isApproved ? 'ok' : (r.moderatedAt ? 'bad' : 'warn');
                    return '<tr><td><input type="checkbox" data-select-review="' + r.id + '"' +
                        (state.selectedReviews.has(r.id) ? ' checked' : '') + ' aria-label="Seleccionar reseña"></td>' +
                        '<td style="max-width:150px">' + esc(r.productName) + '</td>' +
                        '<td>' + esc(r.authorName) + (r.authorEmail ? '<br><span class="adm-subtitle">' + esc(r.authorEmail) + '</span>' : '') + '</td>' +
                        '<td style="color:#f5a623;white-space:nowrap;letter-spacing:1px" title="' + r.rating + '/5">' + stars + '</td>' +
                        '<td style="max-width:280px;white-space:normal">' +
                        (r.title ? '<strong>' + esc(r.title) + '</strong><br>' : '') +
                        '<span style="font-size:.8rem;color:var(--text-secondary)">' + esc(excerpt) + '</span></td>' +
                        '<td>' + badge(stateLabel, stateKind) + '</td>' +
                        '<td style="white-space:nowrap">' + new Date(r.createdAt).toLocaleDateString() + '</td>' +
                        '<td><div class="adm-row-actions">' +
                        '<button class="adm-btn adm-btn--sm" data-review-view="' + r.id + '">View</button>' +
                        (r.isApproved
                            ? '<button class="adm-btn adm-btn--sm" data-review-moderate="' + r.id + '" data-approve="0">Reject</button>'
                            : '<button class="adm-btn adm-btn--sm adm-btn--primary" data-review-moderate="' + r.id + '" data-approve="1">Approve</button>') +
                        '<button class="adm-btn adm-btn--sm adm-btn--danger" data-review-del="' + r.id + '">Delete</button>' +
                        '</div></td></tr>';
                }).join('') + '</tbody></table>' : '<p class="adm-empty">No reviews found.</p>';
            updateReviewsBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    function updateReviewsBulk() {
        var n = state.selectedReviews.size;
        $('reviews-bulk').hidden = n === 0;
        $('reviews-bulk-count').textContent = n + (n === 1 ? ' review selected' : ' reviews selected');
        var all = $('reviews-table').querySelector('[data-select-all-reviews]');
        var boxes = $('reviews-table').querySelectorAll('[data-select-review]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    $('review-status').addEventListener('change', loadReviews);
    $('review-refresh').addEventListener('click', loadReviews);
    $('review-search').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadReviews(); });
    $('reviews-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-reviews]');
        if (all) {
            $('reviews-table').querySelectorAll('[data-select-review]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedReviews.add(Number(box.dataset.selectReview));
                else state.selectedReviews.delete(Number(box.dataset.selectReview));
            });
            updateReviewsBulk();
            return;
        }
        var pick = e.target.closest('[data-select-review]');
        if (pick) {
            var id = Number(pick.dataset.selectReview);
            if (pick.checked) state.selectedReviews.add(id);
            else state.selectedReviews.delete(id);
            updateReviewsBulk();
        }
    });
    $('reviews-table').addEventListener('click', function (e) {
        var view = e.target.closest('[data-review-view]');
        if (view) {
            var review = state.reviews.find(function (r) { return r.id === Number(view.dataset.reviewView); });
            if (review) viewReview(review);
            return;
        }
        var mod = e.target.closest('[data-review-moderate]');
        if (mod) {
            moderateReview(Number(mod.dataset.reviewModerate), mod.dataset.approve === '1');
            return;
        }
        var del = e.target.closest('[data-review-del]');
        if (del && window.confirm('Delete this review?')) {
            S.api('/api/admin/reviews/' + del.dataset.reviewDel, { method: 'DELETE' })
                .then(function () { S.toast('Review deleted'); loadReviews(); })
                .catch(function (err) { S.toast(err.message, 'error'); });
        }
    });
    function moderateReview(id, approved) {
        S.api('/api/admin/reviews/' + id, { method: 'PATCH', body: { isApproved: approved } })
            .then(function () {
                S.toast(approved ? 'Review approved' : 'Review rejected');
                loadReviews();
            })
            .catch(function (err) { S.toast(err.message, 'error'); });
    }
    function viewReview(r) {
        openModal(r.productName + ' · ' + r.rating + '/5',
            '<p class="adm-subtitle">' + esc(r.authorName) +
            (r.authorEmail ? ' · ' + esc(r.authorEmail) : '') +
            ' · ' + new Date(r.createdAt).toLocaleString() + '</p>' +
            (r.title ? '<h3 class="adm-section__title" style="font-size:1rem;margin:14px 0 6px">' + esc(r.title) + '</h3>' : '') +
            '<p style="font-size:.88rem;line-height:1.75;white-space:pre-line;margin-top:12px">' + esc(r.body) + '</p>',
            null);
    }
    $('reviews-bulk-approve').addEventListener('click', function () { bulkModerateReviews(true); });
    $('reviews-bulk-reject').addEventListener('click', function () { bulkModerateReviews(false); });
    async function bulkModerateReviews(approved) {
        var ids = Array.from(state.selectedReviews);
        if (!ids.length) return;
        try {
            var res = await S.api('/api/admin/reviews/bulk-moderate', {
                method: 'POST', body: { ids: ids, isApproved: approved }
            });
            state.selectedReviews.clear();
            S.toast(res.updated + (approved ? ' reviews approved' : ' reviews rejected'));
            loadReviews();
        } catch (err) { S.toast(err.message, 'error'); }
    }
    $('reviews-bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selectedReviews);
        if (!ids.length) return;
        if (!confirm('Delete ' + ids.length + ' selected reviews?')) return;
        try {
            var res = await S.api('/api/admin/reviews/bulk-delete', { method: 'POST', body: { ids: ids } });
            state.selectedReviews.clear();
            S.toast(res.deleted + ' reviews deleted');
            loadReviews();
        } catch (err) { S.toast(err.message, 'error'); }
    });

    // ── Newsletter ─────────────────────────────────────────────────────────
    $('campaign-send').addEventListener('click', async function () {
        var subject = $('campaign-subject').value.trim();
        var body = $('campaign-body').value.trim();
        if (subject.length < 3) { S.toast('Write a subject first', 'error'); return; }
        if (body.length < 10) { S.toast('Write a longer message', 'error'); return; }
        if (!confirm('Send this campaign to every newsletter subscriber?')) return;
        var btn = this;
        btn.disabled = true;
        $('campaign-status').textContent = 'Sending…';
        try {
            var res = await S.api('/api/admin/newsletter/campaign', {
                method: 'POST', body: { subject: subject, body: body }
            });
            S.toast(res.sent + ' emails sent');
            $('campaign-status').textContent = 'Sent to ' + res.sent + ' subscribers.';
            $('campaign-subject').value = '';
            $('campaign-body').value = '';
        } catch (err) {
            S.toast(err.message, 'error');
            $('campaign-status').textContent = '';
        }
        btn.disabled = false;
    });
    async function loadNewsletter() {
        try {
            var list = await S.api('/api/admin/newsletter');
            $('campaign-count').textContent = list.length
                ? 'Email ' + list.length + ' subscriber' + (list.length === 1 ? '' : 's') + '.'
                : 'No subscribers yet.';
            var ids = new Set(list.map(function (n) { return n.id; }));
            state.selectedSubs.forEach(function (id) { if (!ids.has(id)) state.selectedSubs.delete(id); });
            $('newsletter-table').innerHTML = list.length ?
                '<table class="adm-table"><thead><tr><th><input type="checkbox" data-select-all-subs aria-label="Seleccionar todos"></th><th>Email</th><th>Date</th><th></th></tr></thead><tbody>' +
                list.map(function (n) {
                    return '<tr><td><input type="checkbox" data-select-sub="' + n.id + '"' +
                        (state.selectedSubs.has(n.id) ? ' checked' : '') + ' aria-label="Seleccionar ' + esc(n.email) + '"></td>' +
                        '<td>' + esc(n.email) + '</td><td>' + new Date(n.createdAt).toLocaleDateString() + '</td>' +
                        '<td><button class="adm-btn adm-btn--sm adm-btn--danger" data-sub="' + n.id + '">Delete</button></td></tr>';
                }).join('') + '</tbody></table>' : '<p class="adm-empty">No subscribers yet.</p>';
            updateSubsBulk();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    function updateSubsBulk() {
        var n = state.selectedSubs.size;
        $('newsletter-bulk').hidden = n === 0;
        $('newsletter-bulk-count').textContent = n + (n === 1 ? ' suscriptor seleccionado' : ' suscriptores seleccionados');
        var all = $('newsletter-table').querySelector('[data-select-all-subs]');
        var boxes = $('newsletter-table').querySelectorAll('[data-select-sub]');
        if (all) all.checked = boxes.length > 0 && n === boxes.length;
    }
    $('newsletter-table').addEventListener('change', function (e) {
        var all = e.target.closest('[data-select-all-subs]');
        if (all) {
            $('newsletter-table').querySelectorAll('[data-select-sub]').forEach(function (box) {
                box.checked = all.checked;
                if (all.checked) state.selectedSubs.add(Number(box.dataset.selectSub));
                else state.selectedSubs.delete(Number(box.dataset.selectSub));
            });
            updateSubsBulk();
            return;
        }
        var pick = e.target.closest('[data-select-sub]');
        if (pick) {
            var id = Number(pick.dataset.selectSub);
            if (pick.checked) state.selectedSubs.add(id);
            else state.selectedSubs.delete(id);
            updateSubsBulk();
        }
    });
    $('newsletter-table').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-sub]');
        if (!btn) return;
        S.api('/api/admin/newsletter/' + btn.dataset.sub, { method: 'DELETE' })
            .then(function () { S.toast('Subscriber removed'); loadNewsletter(); })
            .catch(function (err) { S.toast(err.message, 'error'); });
    });
    $('newsletter-bulk-delete').addEventListener('click', async function () {
        var ids = Array.from(state.selectedSubs);
        if (!ids.length) return;
        if (!confirm('¿Eliminar ' + ids.length + ' suscriptores seleccionados?')) return;
        try {
            var res = await S.api('/api/admin/newsletter/bulk-delete', { method: 'POST', body: { ids: ids } });
            state.selectedSubs.clear();
            S.toast(res.deleted + ' suscriptores eliminados');
            loadNewsletter();
        } catch (err) { S.toast(err.message, 'error'); }
    });

    // ── Audit log ──────────────────────────────────────────────────────────
    var ACTION_KIND = {
        create: 'ok', update: 'warn', delete: 'bad', 'bulk-delete': 'bad',
        status: 'warn', 'bulk-status': 'warn', stock: 'warn', role: 'warn',
        active: 'warn', 'bulk-enable': 'ok', 'bulk-disable': 'bad',
        approve: 'ok', reject: 'bad', 'bulk-approve': 'ok', 'bulk-reject': 'bad',
        backup: 'ok', restore: 'bad', upload: 'ok'
    };
    async function loadAudit() {
        try {
            var params = new URLSearchParams({ limit: '150' });
            var entity = $('audit-entity').value;
            var actor = $('audit-actor').value.trim();
            if (entity) params.set('entity', entity);
            if (actor) params.set('actor', actor);
            state.audit = await S.api('/api/admin/audit?' + params.toString());
            $('audit-table').innerHTML = state.audit.length ?
                '<table class="adm-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>' +
                state.audit.map(function (a) {
                    return '<tr><td>' + new Date(a.createdAt).toLocaleString() + '</td>' +
                        '<td>' + esc(a.actor) + '</td>' +
                        '<td>' + badge(a.action, ACTION_KIND[a.action] || '') + '</td>' +
                        '<td>' + esc(a.entity) + (a.entityId ? ' <span class="adm-subtitle">#' + esc(a.entityId) + '</span>' : '') + '</td>' +
                        '<td>' + esc(a.details) + '</td></tr>';
                }).join('') + '</tbody></table>' : '<p class="adm-empty">No activity recorded yet.</p>';
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('audit-refresh').addEventListener('click', loadAudit);
    $('audit-entity').addEventListener('change', loadAudit);
    $('audit-actor').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadAudit(); });

    // ── CSV exports ────────────────────────────────────────────────────────
    function saveBlob(blob, filename) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }
    async function exportCsv(type) {
        try {
            var res = await fetch('/api/admin/export/' + type, {
                headers: { Authorization: 'Bearer ' + S.token() }
            });
            if (!res.ok) {
                var data = null;
                try { data = await res.json(); } catch (e) { /* ignore */ }
                throw new Error((data && data.error) || ('Error ' + res.status));
            }
            var blob = await res.blob();
            saveBlob(blob, 'stuffsus-' + type + '.csv');
            S.toast('CSV exportado');
        } catch (err) { S.toast(err.message, 'error'); }
    }
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-export]');
        if (btn) { e.preventDefault(); exportCsv(btn.dataset.export); }
    });

    // ── Backup & health ────────────────────────────────────────────────────
    async function downloadBackup() {
        var btn = $('backup-download');
        btn.disabled = true;
        try {
            var res = await fetch('/api/admin/backup', {
                headers: { Authorization: 'Bearer ' + S.token() }
            });
            if (!res.ok) {
                var data = null;
                try { data = await res.json(); } catch (e) { /* ignore */ }
                throw new Error((data && data.error) || ('Error ' + res.status));
            }
            var disposition = res.headers.get('content-disposition') || '';
            var match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition);
            var name = match ? decodeURIComponent(match[1].replace(/"/g, '')) : 'stuffsus-backup.db';
            saveBlob(await res.blob(), name);
            S.toast('Copia de seguridad descargada');
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    }
    $('backup-download').addEventListener('click', downloadBackup);
    $('restore-run').addEventListener('click', async function () {
        var fileInput = $('restore-file');
        var file = fileInput.files && fileInput.files[0];
        if (!file) { S.toast('Selecciona un archivo .db', 'error'); return; }
        var confirmation = $('restore-confirm').value.trim();
        if (confirmation.toUpperCase() !== 'RESTORE') {
            S.toast('Escribe RESTORE para confirmar la restauración', 'error');
            return;
        }
        if (!confirm('Esto reemplazará la base de datos actual. Se guardará una copia de seguridad antes. ¿Continuar?')) return;
        var btn = this;
        btn.disabled = true;
        try {
            var res = await S.upload('/api/admin/restore?confirm=' + encodeURIComponent(confirmation), file);
            S.toast('Base de datos restaurada. Copia previa: ' + res.backup);
            fileInput.value = '';
            $('restore-confirm').value = '';
            await loadAll();
            loadAudit();
            loadHealth();
        } catch (err) { S.toast(err.message, 'error'); }
        btn.disabled = false;
    });

    function formatUptime(seconds) {
        seconds = Number(seconds) || 0;
        var h = Math.floor(seconds / 3600);
        var m = Math.floor((seconds % 3600) / 60);
        var s = seconds % 60;
        return (h ? h + 'h ' : '') + (m ? m + 'm ' : '') + s + 's';
    }
    async function loadHealth() {
        try {
            var res = await fetch('/api/health');
            var d = await res.json();
            $('health-status').innerHTML =
                '<div class="adm-row-actions" style="align-items:center">' +
                badge(d.status === 'ok' ? 'API online' : 'Degraded', d.status === 'ok' ? 'ok' : 'bad') +
                badge('Database ' + (d.database ? 'connected' : 'unavailable'), d.database ? 'ok' : 'bad') +
                '</div>' +
                '<p class="adm-subtitle" style="margin-top:10px">Version ' + esc(d.version) +
                ' · Uptime ' + formatUptime(d.uptimeSeconds) +
                ' · Checked ' + new Date(d.time).toLocaleTimeString() + '</p>';
        } catch (err) {
            $('health-status').innerHTML = badge('API unreachable', 'bad') +
                '<p class="adm-subtitle" style="margin-top:10px">' + esc(err.message) + '</p>';
        }
    }
    $('health-refresh').addEventListener('click', loadHealth);
})();
