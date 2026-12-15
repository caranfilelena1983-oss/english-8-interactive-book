/* Login page: shows the error from ?err=, remembers the last e-mail on this device,
   show/hide for the code, and a "signing in" state. The form itself works without JS. */
(function () {
  'use strict';

  var MESSAGES = {
    code: ['Wrong access code.', 'Неверный код доступа.', 'Cod de acces greșit.'],
    email: ['Please enter a valid e-mail address.', 'Введите правильный адрес почты.', 'Introduceți o adresă de e-mail validă.'],
    rate: ['Too many attempts. Please try again in 15 minutes.', 'Слишком много попыток. Попробуйте через 15 минут.', 'Prea multe încercări. Încercați din nou peste 15 minute.'],
    blocked: ['Access for this e-mail is closed. Please contact the author of the book.', 'Доступ для этой почты закрыт. Обратитесь к автору книги.', 'Accesul pentru acest e-mail este închis. Contactați autoarea cărții.']
  };
  var KEY = 'teacher-library:email';

  var form = document.getElementById('login-form');
  var email = document.getElementById('email');
  var code = document.getElementById('code');
  var submit = document.getElementById('submit');
  var toggle = document.getElementById('toggle-code');

  function store(fn) { try { return fn(window.localStorage); } catch (e) { return null; } }

  var saved = store(function (s) { return s.getItem(KEY); });
  if (saved && !email.value) email.value = saved;

  function showError(kind) {
    var m = MESSAGES[kind];
    document.getElementById('alert-en').textContent = m[0];
    document.getElementById('alert-ru').textContent = m[1];
    document.getElementById('alert-ro').textContent = m[2];
    document.getElementById('alert').hidden = false;
    if (kind === 'email' || kind === 'code') (kind === 'email' ? email : code).setAttribute('aria-invalid', 'true');
  }

  var err = new URLSearchParams(location.search).get('err');
  if (err && MESSAGES[err]) {
    showError(err);
    // tidy the address bar so a reload does not repeat the message
    if (history.replaceState) history.replaceState(null, '', location.pathname);
  }
  // focus the field to fill (not on phones without an error: the keyboard would cover the page)
  if (err || window.matchMedia('(min-width: 700px)').matches) (err === 'email' || !email.value ? email : code).focus();

  [email, code].forEach(function (input) {
    input.addEventListener('input', function () { input.removeAttribute('aria-invalid'); });
  });

  toggle.addEventListener('click', function () {
    var show = code.type === 'password';
    code.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
    toggle.setAttribute('aria-label', show ? 'Hide code' : 'Show code');
    code.focus();
  });

  form.addEventListener('submit', function (e) {
    var v = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { e.preventDefault(); showError('email'); email.focus(); return; }
    if (!code.value.trim()) { e.preventDefault(); code.setAttribute('aria-invalid', 'true'); code.focus(); return; }
    email.value = v;
    store(function (s) { s.setItem(KEY, v.toLowerCase()); });
    submit.disabled = true;
    submit.firstElementChild.textContent = 'Signing in… · Вход… · Se conectează…';
  });

  // coming back with the Back button: re-enable the button
  window.addEventListener('pageshow', function () {
    submit.disabled = false;
    submit.firstElementChild.innerHTML = 'Open my books <span class="tr">· Войти · Intră</span>';
  });
})();
