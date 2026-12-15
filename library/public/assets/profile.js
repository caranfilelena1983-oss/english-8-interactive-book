/* "Where do you teach?" -- asked once on the "My books" page, until the teacher has said the
   district and the locality (GET /api/profile -> {need}). The answer goes to POST /api/profile
   and is shown to the book's author in the administrator's panel. If the site cannot be reached
   the window simply does not appear (or closes) and the question comes back on a later visit. */
(function () {
  'use strict';
  if (!window.fetch || !window.HTMLDialogElement) return;
  var DISTRICTS = ['Comrat', 'Ceadîr-Lunga', 'Vulcănești'];
  var OTHER = 'Other';

  function node(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;
    return n;
  }

  function ask() {
    var dlg = node('dialog', 'profile');
    dlg.setAttribute('aria-labelledby', 'profile-title');
    dlg.innerHTML =
      '<form method="dialog" novalidate>' +
        '<p class="eyebrow">One question <span class="tr">· Один вопрос · O întrebare</span></p>' +
        '<h2 id="profile-title">Where do you teach?</h2>' +
        '<p class="lead">It helps the author see where the book is used. We ask only once.' +
          '<span class="tr">Чтобы автор видела, где работают с книгой. Спрашиваем один раз.</span>' +
          '<span class="tr">Ca autoarea să vadă unde este folosită cartea. Întrebăm o singură dată.</span></p>' +
        '<fieldset class="field pick"><legend class="field-label">District <span class="tr">· Район · Raionul</span></legend>' +
          '<div class="pick-row" role="radiogroup" aria-label="District"></div>' +
          '<input id="profile-district" type="text" maxlength="60" autocomplete="off" placeholder="District · Район · Raionul" hidden>' +
        '</fieldset>' +
        '<label class="field" for="profile-locality"><span class="field-label">Locality <span class="tr">· Город или село · Oraș sau sat</span></span>' +
          '<input id="profile-locality" type="text" maxlength="80" autocomplete="address-level2" placeholder="Town or village" required></label>' +
        '<label class="field" for="profile-name"><span class="field-label">Your name <span class="tr">· Ваше имя · Numele dvs. (optional · по желанию · opțional)</span></span>' +
          '<input id="profile-name" type="text" maxlength="80" autocomplete="name"></label>' +
        '<button class="btn btn-block" type="submit"><span>Save <span class="tr">· Сохранить · Salvează</span></span></button>' +
      '</form>';
    var row = dlg.querySelector('.pick-row');
    var other = dlg.querySelector('#profile-district');
    var locality = dlg.querySelector('#profile-locality');
    var name = dlg.querySelector('#profile-name');
    var submit = dlg.querySelector('button[type="submit"]');
    var chosen = '';

    DISTRICTS.concat([OTHER]).forEach(function (d) {
      var b = node('button', 'pick-btn');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.textContent = d === OTHER ? 'Other · Другой · Altul' : d;
      b.addEventListener('click', function () {
        chosen = d;
        Array.prototype.forEach.call(row.children, function (x) { x.setAttribute('aria-checked', String(x === b)); });
        other.hidden = d !== OTHER;
        row.removeAttribute('data-invalid');
        (d === OTHER ? other : locality).focus();
      });
      row.appendChild(b);
    });
    [other, locality].forEach(function (i) { i.addEventListener('input', function () { i.removeAttribute('aria-invalid'); }); });

    dlg.addEventListener('cancel', function (e) { e.preventDefault(); });   // Esc does not skip the question
    dlg.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var district = chosen === OTHER ? other.value.trim() : chosen;
      if (!district) {
        if (chosen === OTHER) { other.setAttribute('aria-invalid', 'true'); other.focus(); }
        else { row.setAttribute('data-invalid', 'true'); row.firstChild.focus(); }
        return;
      }
      if (!locality.value.trim()) { locality.setAttribute('aria-invalid', 'true'); locality.focus(); return; }
      submit.disabled = true;
      var close = function () { dlg.close(); dlg.remove(); };
      fetch('/api/profile', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ district: district, locality: locality.value, name: name.value })
      }).then(function (r) { if (r.status === 401) location.href = '/'; else close(); }, close);
    });

    document.body.appendChild(dlg);
    dlg.showModal();
  }

  fetch('/api/profile', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (p) { if (p && p.need === true) ask(); })
    .catch(function () { /* not now */ });
})();
