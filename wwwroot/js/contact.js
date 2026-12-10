/* Stuffsus — contact form */
(function () {
    'use strict';

    var form = document.getElementById('contact-form');
    var status = document.getElementById('contact-status');
    var submit = document.getElementById('contact-submit');
    if (!form) return;

    function setStatus(message, error) {
        status.textContent = message;
        status.classList.toggle('contact-form__status--error', !!error);
        status.classList.toggle('contact-form__status--ok', !error);
    }

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        submit.disabled = true;
        setStatus('Sending…', false);
        try {
            var response = await fetch('/api/contact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: form.elements.name.value.trim(),
                    email: form.elements.email.value.trim(),
                    subject: form.elements.subject.value.trim(),
                    body: form.elements.body.value.trim(),
                    website: form.elements.website.value
                })
            });
            var data = await response.json().catch(function () { return {}; });
            if (!response.ok) throw new Error(data.error || 'Could not send your message.');
            form.reset();
            setStatus(data.message || 'Message received. We will reply as soon as possible.', false);
        } catch (error) {
            setStatus(error.message || 'Could not send your message.', true);
        }
        submit.disabled = false;
    });
})();
