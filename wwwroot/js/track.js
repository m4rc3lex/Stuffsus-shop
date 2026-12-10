/* Stuffsus — public order tracking */
(function () {
    'use strict';

    var STATUS = {
        Pending: 'Pending', Paid: 'Paid', Shipped: 'Shipped',
        Delivered: 'Delivered', Cancelled: 'Cancelled'
    };
    var RETURN_STATUS = {
        Requested: 'Requested', Approved: 'Approved', Rejected: 'Rejected',
        Refunded: 'Refunded', Cancelled: 'Cancelled'
    };
    var form = document.getElementById('track-form');
    var statusEl = document.getElementById('track-status');
    var resultEl = document.getElementById('track-result');
    var submit = document.getElementById('track-submit');
    resultEl.addEventListener('change', function () { refreshReturnTotal(); });
    resultEl.addEventListener('input', function () { refreshReturnTotal(); });

    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function money(value) {
        try {
            return new Intl.NumberFormat('en-US', {
                style: 'currency', currency: 'USD'
            }).format(Number(value) || 0);
        } catch (e) { return '$' + (Number(value) || 0).toFixed(2); }
    }
    function date(value) {
        try { return new Date(value).toLocaleString(); } catch (e) { return ''; }
    }
    function setStatus(message, kind) {
        statusEl.textContent = message || '';
        statusEl.className = 'contact-form__status contact-form__wide' +
            (kind ? ' contact-form__status--' + kind : '');
    }

    function timeline(order) {
        var events = order.events || [];
        if (!events.length) return '';
        return '<div class="ss-order-timeline"><div class="ss-order-timeline__title">Order timeline</div>' +
            events.map(function (ev) {
                return '<div class="ss-order-timeline__item"><span class="ss-order-timeline__dot"></span><div>' +
                    '<strong>' + esc(STATUS[ev.status] || ev.status) + '</strong> ' +
                    '<span class="ss-muted">' + esc(date(ev.createdAt)) + '</span>' +
                    (ev.note ? '<div class="ss-muted">' + esc(ev.note) + '</div>' : '') +
                    '</div></div>';
            }).join('') + '</div>';
    }

    function canReturn(order) {
        if (order.status !== 'Delivered') return false;
        var active = (order.returns || []).some(function (r) {
            return r.status === 'Requested' || r.status === 'Approved' || r.status === 'Refunded';
        });
        if (active) return false;
        var delivered = (order.events || []).filter(function (ev) { return ev.status === 'Delivered'; })
            .map(function (ev) { return new Date(ev.createdAt).getTime(); })
            .filter(function (time) { return !isNaN(time); });
        if (delivered.length && Date.now() - Math.max.apply(null, delivered) > 30 * 86400000) return false;
        return true;
    }
    function returnLines(order) {
        return (order.items || []).map(function (item) {
            return '<label class="ss-return-line">' +
                '<input type="checkbox" data-track-return-item="' + item.id + '" data-price="' + item.unitPrice +
                '" data-max="' + item.quantity + '">' +
                '<span class="ss-return-line__name">' + esc(item.productName) + '</span>' +
                '<span class="ss-muted">' + money(item.unitPrice) + ' × ' +
                '<input type="number" class="ss-return-qty" min="1" max="' + item.quantity +
                '" value="' + item.quantity + '" data-track-return-qty="' + item.id + '"></span></label>';
        }).join('');
    }
    function refreshReturnTotal() {
        var total = 0;
        resultEl.querySelectorAll('[data-track-return-item]').forEach(function (box) {
            if (!box.checked) return;
            var qty = resultEl.querySelector('[data-track-return-qty="' + box.dataset.trackReturnItem + '"]');
            var quantity = Math.min(Number(box.dataset.max), Math.max(1, Number(qty ? qty.value : 1) || 1));
            total += Number(box.dataset.price) * quantity;
        });
        var out = document.getElementById('track-return-total');
        if (out) out.textContent = money(total);
    }
    async function submitReturn(order) {
        var items = [];
        resultEl.querySelectorAll('[data-track-return-item]').forEach(function (box) {
            if (!box.checked) return;
            var qty = resultEl.querySelector('[data-track-return-qty="' + box.dataset.trackReturnItem + '"]');
            var quantity = Math.min(Number(box.dataset.max), Math.max(1, Number(qty ? qty.value : 1) || 1));
            items.push({ orderItemId: Number(box.dataset.trackReturnItem), quantity: quantity });
        });
        if (!items.length) { setStatus('Select at least one item to return.', 'error'); return; }
        var reason = (document.getElementById('track-return-reason').value || '').trim();
        if (reason.length < 5) { setStatus('Tell us the reason for the return.', 'error'); return; }
        var button = document.getElementById('track-return-submit');
        button.disabled = true;
        try {
            var res = await fetch('/api/orders/lookup/returns', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    number: order.number, email: order.email, reason: reason, items: items
                })
            });
            var data = null;
            try { data = await res.json(); } catch (e) { /* no body */ }
            if (!res.ok) {
                setStatus((data && data.error) || 'We could not submit your return.', 'error');
                button.disabled = false;
                return;
            }
            form.elements.number.value = order.number;
            form.elements.email.value = order.email;
            await lookup(order.number, order.email);
            setStatus('Return requested. We will review it and email you.', 'ok');
        } catch (e) {
            setStatus('Network error. Please try again.', 'error');
            button.disabled = false;
        }
    }
    function render(order) {
        var items = (order.items || []).map(function (item) {
            return '<div class="track-item"><span>' + item.quantity + ' × ' + esc(item.productName) +
                '</span><strong>' + money(item.unitPrice * item.quantity) + '</strong></div>';
        }).join('');
        var returns = (order.returns || []).filter(function (r) { return r.status !== 'Cancelled'; });
        var returnsHtml = (returns.length || canReturn(order))
            ? '<div class="track-block"><h2>Returns</h2>' +
              returns.map(function (r) {
                  return '<div class="track-item"><span>' + esc(RETURN_STATUS[r.status] || r.status) +
                      ' · ' + esc((r.items || []).map(function (i) {
                          return i.quantity + ' × ' + i.productName;
                      }).join(', ')) + '</span><strong>' + money(r.refundAmount) + '</strong></div>';
              }).join('') +
              (canReturn(order)
                  ? '<p class="ss-muted" style="margin-top:10px">You can request a return within 30 days of delivery.</p>' +
                    '<button type="button" class="btn btn--secondary" id="track-return-toggle">Request a return</button>' +
                    '<div id="track-return-form" hidden>' +
                    '<div class="ss-return-items"><div class="ss-return-items__title">Select the items to return</div>' +
                    returnLines(order) + '</div>' +
                    '<label class="adm-field adm-field--wide" style="margin-top:12px">Reason for return' +
                    '<textarea class="adm-textarea" id="track-return-reason" maxlength="1000" ' +
                    'placeholder="Tell us why you want to return these items…"></textarea></label>' +
                    '<p class="ss-return-refund">Estimated refund: <strong id="track-return-total">' +
                    money(0) + '</strong></p>' +
                    '<button type="button" class="btn btn--primary" id="track-return-submit">Submit return request</button>' +
                    '</div>'
                  : '') + '</div>'
            : '';
        var delivery = [order.address, order.city, order.zip, order.country]
            .filter(Boolean).map(esc).join(', ');

        resultEl.innerHTML =
            '<div class="track-head"><div><span class="track-head__number">' + esc(order.number) + '</span>' +
            '<span class="ss-muted">' + esc(date(order.createdAt)) + '</span></div>' +
            '<span class="ss-status ss-status--' + esc(String(order.status).toLowerCase()) + '">' +
            esc(STATUS[order.status] || order.status) + '</span></div>' +
            (order.trackingNumber ? '<div class="track-tracking"><strong>Tracking' +
                (order.carrier ? ' · ' + esc(order.carrier) : '') + ':</strong> ' +
                esc(order.trackingNumber) + '</div>' : '') +
            '<div class="track-block"><h2>Items</h2>' + items +
            '<div class="track-item"><span>Subtotal</span><strong>' + money(order.subtotal) + '</strong></div>' +
            (order.discount > 0 ? '<div class="track-item"><span>Discount' +
                (order.couponCode ? ' (' + esc(order.couponCode) + ')' : '') + '</span><strong>−' +
                money(order.discount) + '</strong></div>' : '') +
            '<div class="track-item"><span>Shipping</span><strong>' +
            (order.shipping > 0 ? money(order.shipping) : 'Free') + '</strong></div>' +
            '<div class="track-item"><span>Tax</span><strong>' + money(order.tax) + '</strong></div>' +
            '<div class="track-total"><span>Total</span><strong>' + money(order.total) + '</strong></div></div>' +
            '<div class="track-block"><h2>Delivery</h2><p class="ss-muted">' +
            esc(order.customerName) + '<br>' + delivery + '</p></div>' +
            (order.customerNote ? '<div class="track-block"><h2>Order note</h2><p class="ss-muted">' +
                esc(order.customerNote) + '</p></div>' : '') +
            timeline(order) + returnsHtml +
            '<p class="ss-muted" style="margin-top:18px">Need to change or return something? ' +
            '<a href="/contact.html">Contact support</a>.</p>';
        resultEl.hidden = false;
        var toggle = document.getElementById('track-return-toggle');
        if (toggle) {
            toggle.addEventListener('click', function () {
                var block = document.getElementById('track-return-form');
                block.hidden = !block.hidden;
                toggle.textContent = block.hidden ? 'Request a return' : 'Hide return form';
            });
        }
        var submitBtn = document.getElementById('track-return-submit');
        if (submitBtn) submitBtn.addEventListener('click', function () { submitReturn(order); });
        resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async function lookup(number, email) {
        submit.disabled = true;
        setStatus('Looking up your order…', '');
        try {
            var res = await fetch('/api/orders/lookup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ number: number, email: email })
            });
            var data = null;
            try { data = await res.json(); } catch (e) { /* no body */ }
            if (!res.ok) {
                resultEl.hidden = true;
                setStatus((data && data.error) || 'We could not find that order. Check the number and email.',
                    'error');
                return;
            }
            setStatus('', '');
            render(data);
        } catch (e) {
            resultEl.hidden = true;
            setStatus('Network error. Please try again.', 'error');
        } finally {
            submit.disabled = false;
        }
    }

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        var number = form.elements.number.value.trim();
        var email = form.elements.email.value.trim();
        if (!number || !email) { setStatus('Enter the order number and email.', 'error'); return; }
        lookup(number, email);
    });

    var params = new URLSearchParams(window.location.search);
    if (params.get('number')) form.elements.number.value = params.get('number');
    if (params.get('email')) form.elements.email.value = params.get('email');
    if (params.get('number') && params.get('email')) {
        lookup(form.elements.number.value, form.elements.email.value);
    }
})();
