/* The administrator's panel (/admin). The page holds no data: it asks /api/admin/data, shows the
   sign-in form when the answer is 401, otherwise loads every page of teachers plus the list of
   the book's activities (/admin-data/<book>.json) and draws the five sections in the browser.
   Everything that comes from the server is put on the page as text, never as HTML. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- words (ru, ro, en)
  var LANGS = ['ru', 'ro', 'en'];
  var LOCALE = { ru: 'ru-RU', ro: 'ro-RO', en: 'en-GB' };
  var T = {
    brandSub: ['Панель администратора', 'Panoul administratorului', 'Administrator panel'],
    signOut: ['Выйти', 'Ieșire', 'Sign out'],
    loading: ['Загрузка…', 'Se încarcă…', 'Loading…'],
    signinEyebrow: ['Только для администратора', 'Doar pentru administrator', 'Administrator only'],
    signinTitle: ['Вход в панель', 'Intrare în panou', 'Sign in to the panel'],
    signinLead: ['Введите почту администратора и личный пароль.', 'Introduceți e-mailul administratorului și parola personală.', 'Enter the administrator e-mail and your own password.'],
    email: ['Почта', 'E-mail', 'E-mail'],
    password: ['Пароль', 'Parola', 'Password'],
    signIn: ['Войти', 'Intră', 'Sign in'],
    signingIn: ['Вход…', 'Se conectează…', 'Signing in…'],
    backToSite: ['← На страницу входа для учителей', '← La pagina de intrare pentru profesori', '← To the teachers\' sign-in page'],
    errPass: ['Неверная почта или пароль.', 'E-mail sau parolă greșită.', 'Wrong e-mail or password.'],
    errRate: ['Слишком много попыток. Попробуйте через 15 минут.', 'Prea multe încercări. Încercați peste 15 minute.', 'Too many attempts. Please try again in 15 minutes.'],
    errOff: ['Вход администратора ещё не настроен.', 'Intrarea administratorului nu este configurată încă.', 'The administrator sign-in is not set up yet.'],
    errLater: ['Сейчас войти не получается. Попробуйте чуть позже.', 'Acum nu se poate intra. Încercați puțin mai târziu.', 'Sign-in is not possible right now. Please try a little later.'],
    errLoad: ['Не удалось загрузить данные. Нажмите «Обновить».', 'Datele nu s-au încărcat. Apăsați „Actualizează”.', 'Could not load the data. Press “Refresh”.'],
    refresh: ['Обновить', 'Actualizează', 'Refresh'],
    tabOverview: ['Обзор', 'Sumar', 'Overview'],
    tabTeachers: ['Учителя', 'Profesori', 'Teachers'],
    tabExercises: ['Задания', 'Exerciții', 'Exercises'],
    tabPlaces: ['Населённые пункты', 'Localități', 'Localities'],
    tabSettings: ['Настройки', 'Setări', 'Settings'],
    tileTeachers: ['Учителей всего', 'Profesori în total', 'Teachers in all'],
    tileNew: ['новых за 7 дней: {0}', 'noi în 7 zile: {0}', 'new in 7 days: {0}'],
    tileOnline: ['Сейчас на сайте', 'Online acum', 'Online now'],
    tileActive: ['Работали с заданиями за 7 дней', 'Au lucrat cu exercițiile în 7 zile', 'Worked with exercises in 7 days'],
    tileUsed: ['Заданий использовано', 'Exerciții folosite', 'Exercises used'],
    tileOf: ['из {0} в книге', 'din {0} în carte', 'of {0} in the book'],
    tileChecks: ['Проверок ответов', 'Verificări de răspunsuri', 'Answer checks'],
    tileChecksSub: ['кнопка «Check» в заданиях', 'butonul „Check” în exerciții', 'the “Check” button in exercises'],
    chartTitle: ['Работа с заданиями по дням', 'Lucrul cu exercițiile pe zile', 'Work with exercises by day'],
    chartSub: ['Последние 30 дней: сколько раз открывали и проверяли задания, смотрели ответы, слушали аудио.', 'Ultimele 30 de zile: de câte ori au fost deschise și verificate exercițiile, văzute răspunsurile, ascultat audio.', 'The last 30 days: how many times exercises were opened and checked, answers shown, audio played.'],
    chartTip: ['{0}: действий — {1}', '{0}: acțiuni — {1}', '{0}: {1} actions'],
    noUsageYet: ['Данных о заданиях пока нет. Они появляются, когда учителя открывают задания в книге (учёт начат с момента подключения панели).', 'Încă nu sunt date despre exerciții. Ele apar când profesorii deschid exerciții în carte (evidența a început odată cu panoul).', 'No exercise data yet. It appears when teachers open exercises in the book (counting started when the panel was switched on).'],
    topPlaces: ['Откуда учителя', 'De unde sunt profesorii', 'Where the teachers are from'],
    topExercises: ['Самые используемые задания', 'Cele mai folosite exerciții', 'Most used exercises'],
    seeAll: ['Смотреть все', 'Vezi toate', 'See all'],
    search: ['Поиск: почта, имя, населённый пункт', 'Căutare: e-mail, nume, localitate', 'Search: e-mail, name, locality'],
    allDistricts: ['Все районы', 'Toate raioanele', 'All districts'],
    notSaid: ['не указано', 'neindicat', 'not given'],
    csv: ['Скачать таблицу (CSV)', 'Descarcă tabelul (CSV)', 'Download table (CSV)'],
    colTeacher: ['Учитель', 'Profesor', 'Teacher'],
    colDistrict: ['Район', 'Raion', 'District'],
    colLocality: ['Населённый пункт', 'Localitate', 'Locality'],
    colGeo: ['Сеть (примерно)', 'Rețea (aproximativ)', 'Network (approx.)'],
    colFirst: ['Первый вход', 'Prima intrare', 'First sign-in'],
    colLast: ['Последний вход', 'Ultima intrare', 'Last sign-in'],
    colLogins: ['Входов', 'Intrări', 'Sign-ins'],
    colUsed: ['Заданий', 'Exerciții', 'Exercises'],
    colChecks: ['Проверок', 'Verificări', 'Checks'],
    colActive: ['Последняя работа', 'Ultima activitate', 'Last activity'],
    colTeachers: ['Учителей', 'Profesori', 'Teachers'],
    colWorked: ['Работали с заданиями', 'Au lucrat cu exercițiile', 'Worked with exercises'],
    colActions: ['Действий', 'Acțiuni', 'Actions'],
    colEx: ['Задание', 'Exercițiu', 'Exercise'],
    colPage: ['Стр.', 'Pag.', 'Page'],
    colKind: ['Вид', 'Tip', 'Kind'],
    colOpened: ['Открывали', 'Deschis', 'Opened'],
    colChecked: ['Проверяли', 'Verificat', 'Checked'],
    colBest: ['Лучший результат', 'Cel mai bun rezultat', 'Best result'],
    colAvg: ['Средний результат', 'Rezultat mediu', 'Average result'],
    colKey: ['Ответы', 'Răspunsuri', 'Answers'],
    colAudio: ['Аудио', 'Audio', 'Audio'],
    colDay: ['Последний день', 'Ultima zi', 'Last day'],
    colSince: ['Закрыт с', 'Închis din', 'Closed since'],
    online: ['на сайте', 'online', 'online'],
    blocked: ['доступ закрыт', 'acces închis', 'access closed'],
    details: ['Подробнее', 'Detalii', 'Details'],
    nobody: ['Пока никого нет.', 'Încă nu este nimeni.', 'Nobody yet.'],
    nothingFound: ['Ничего не найдено.', 'Nu s-a găsit nimic.', 'Nothing found.'],
    shown: ['Показано: {0} из {1}', 'Afișate: {0} din {1}', 'Shown: {0} of {1}'],
    allUnits: ['Все разделы', 'Toate unitățile', 'All units'],
    onlyUsed: ['Только использованные', 'Doar cele folosite', 'Only used ones'],
    kindInteractive: ['интерактивное', 'interactiv', 'interactive'],
    kindKey: ['с ключом', 'cu cheie', 'key only'],
    kindAudio: ['аудио текста', 'audio al textului', 'text audio'],
    whoUsed: ['Кто использовал', 'Cine a folosit', 'Who used it'],
    usageCsv: ['Скачать всё: учитель × задание (CSV)', 'Descarcă tot: profesor × exercițiu (CSV)', 'Download all: teacher × exercise (CSV)'],
    name: ['Имя', 'Nume', 'Name'],
    usedTitle: ['Что использовал учитель', 'Ce a folosit profesorul', 'What the teacher used'],
    usedNone: ['Этот учитель ещё не открывал задания (или открывал до подключения учёта).', 'Acest profesor încă nu a deschis exerciții (sau le-a deschis înainte de evidență).', 'This teacher has not opened exercises yet (or did before counting began).'],
    close: ['Закрыть', 'Închide', 'Close'],
    block: ['Закрыть доступ', 'Închide accesul', 'Close access'],
    unblock: ['Вернуть доступ', 'Redă accesul', 'Reopen access'],
    remove: ['Удалить данные учителя', 'Șterge datele profesorului', 'Delete the teacher\'s data'],
    askBlock: ['Закрыть доступ для {0}? Учитель не сможет войти и будет выведен с сайта в течение нескольких минут. Доступ можно вернуть.', 'Închideți accesul pentru {0}? Profesorul nu va putea intra și va fi scos de pe site în câteva minute. Accesul poate fi redat.', 'Close access for {0}? The teacher will not be able to sign in and will be signed out within a few minutes. You can reopen access later.'],
    askRemove: ['Удалить все данные о {0}: входы и использованные задания? Это нельзя отменить. Если учитель войдёт снова, он появится как новый.', 'Ștergeți toate datele despre {0}: intrările și exercițiile folosite? Nu se poate anula. Dacă profesorul intră din nou, va apărea ca nou.', 'Delete everything about {0}: sign-ins and exercises used? This cannot be undone. If the teacher signs in again, they appear as new.'],
    cancel: ['Отмена', 'Anulează', 'Cancel'],
    doneBlock: ['Доступ закрыт.', 'Accesul a fost închis.', 'Access closed.'],
    doneUnblock: ['Доступ возвращён.', 'Accesul a fost redat.', 'Access reopened.'],
    doneRemove: ['Данные удалены.', 'Datele au fost șterse.', 'Data deleted.'],
    failed: ['Не получилось. Попробуйте ещё раз.', 'Nu a reușit. Încercați din nou.', 'That did not work. Please try again.'],
    errSelf: ['Нельзя закрыть доступ самому администратору.', 'Nu puteți închide accesul administratorului.', 'You cannot close the administrator\'s own access.'],
    errEmail: ['Введите правильный адрес почты.', 'Introduceți o adresă de e-mail validă.', 'Please enter a valid e-mail address.'],
    setAccount: ['Вы вошли как', 'Sunteți autentificat ca', 'Signed in as'],
    setPwTitle: ['Сменить пароль администратора', 'Schimbă parola administratorului', 'Change the administrator password'],
    setPwLead: ['Не короче 10 символов. После смены на других устройствах нужно войти заново.', 'Cel puțin 10 caractere. După schimbare, pe alte dispozitive trebuie să intrați din nou.', 'At least 10 characters. After the change other devices have to sign in again.'],
    pwCurrent: ['Текущий пароль', 'Parola actuală', 'Current password'],
    pwNew: ['Новый пароль', 'Parola nouă', 'New password'],
    pwRepeat: ['Новый пароль ещё раз', 'Parola nouă încă o dată', 'New password again'],
    pwSave: ['Сменить пароль', 'Schimbă parola', 'Change password'],
    pwDone: ['Пароль изменён.', 'Parola a fost schimbată.', 'Password changed.'],
    pwErrCurrent: ['Текущий пароль неверный.', 'Parola actuală este greșită.', 'The current password is wrong.'],
    pwErrShort: ['Новый пароль слишком короткий: нужно не меньше 10 символов.', 'Parola nouă este prea scurtă: minimum 10 caractere.', 'The new password is too short: at least 10 characters.'],
    pwErrLong: ['Новый пароль слишком длинный.', 'Parola nouă este prea lungă.', 'The new password is too long.'],
    pwErrSame: ['Новые пароли не совпадают.', 'Parolele noi nu coincid.', 'The new passwords do not match.'],
    setBlockedTitle: ['Закрытый доступ', 'Acces închis', 'Closed access'],
    setBlockedLead: ['Эти адреса не могут войти на сайт, даже зная общий код.', 'Aceste adrese nu pot intra pe site, chiar dacă știu codul comun.', 'These addresses cannot sign in, even with the shared code.'],
    setBlockedNone: ['Никому доступ не закрыт.', 'Nimănui nu i s-a închis accesul.', 'Nobody\'s access is closed.'],
    setBlockAdd: ['Закрыть доступ для почты', 'Închide accesul pentru e-mail', 'Close access for an e-mail'],
    setCodeTitle: ['Код доступа для учителей', 'Codul de acces pentru profesori', 'The teachers\' access code'],
    setCodeLead: ['Общий код для всех учителей меняет владелец сайта. После смены кода все учителя входят заново.', 'Codul comun pentru toți profesorii este schimbat de proprietarul site-ului. După schimbare toți profesorii intră din nou.', 'The code shared by all teachers is changed by the site owner. After a change every teacher signs in again.'],
    placesLead: ['Район и населённый пункт учитель указывает сам при первом входе в библиотеку. «Сеть» — место, которое сообщает интернет-провайдер: оно приблизительное.', 'Raionul și localitatea sunt indicate de profesor la prima intrare în bibliotecă. „Rețea” este locul raportat de furnizorul de internet: este aproximativ.', 'The district and locality are given by the teacher at the first visit to the library. “Network” is the place reported by the internet provider: it is approximate.'],
    typeTypein: ['ввод ответа', 'scriere', 'type in'],
    typeChoice: ['выбор из списка', 'alegere din listă', 'choose from a list'],
    typeMatch: ['соединить', 'potrivire', 'matching'],
    typeSingle: ['один ответ', 'un răspuns', 'single choice'],
    typeMulti: ['несколько ответов', 'mai multe răspunsuri', 'multiple choice'],
    typeDragfill: ['перетаскивание', 'tragere', 'drag and drop'],
    typeSort: ['по группам', 'pe grupe', 'sorting'],
    typeCorrect: ['исправить ошибки', 'corectare', 'correct mistakes'],
    typeOrder: ['по порядку', 'ordonare', 'ordering'],
    typeOpen: ['устно / письменно', 'oral / scris', 'speaking / writing'],
    demoShow: ['Показать пример', 'Arată un exemplu', 'Show an example'],
    demoHide: ['К настоящим данным', 'La datele reale', 'Back to the real data'],
    demoBanner: ['Это пример. Учителя, города и цифры на этой странице выдуманы, чтобы показать, как выглядит заполненная панель. Настоящие данные не изменены.', 'Acesta este un exemplu. Profesorii, localitățile și cifrele de pe această pagină sunt inventate, pentru a arăta cum arată panoul completat. Datele reale nu sunt modificate.', 'This is an example. The teachers, places and numbers on this page are made up to show what a filled panel looks like. The real data is unchanged.'],
    demoSettings: ['В примере настройки недоступны. Вернитесь к настоящим данным.', 'În exemplu setările nu sunt disponibile. Reveniți la datele reale.', 'Settings are not available in the example. Go back to the real data.'],
    demoMark: ['пример', 'exemplu', 'example']
  };

  var S = {
    lang: 'ru', tab: 'overview', ready: false, demo: false, real: null,
    teachers: [], online: {}, blocked: {}, me: '', now: Date.now(),
    books: [], index: {}, use: {}, total: 0,
    q: '', district: '', sort: { key: 'last', dir: -1 }, unit: '', onlyUsed: false, openEx: ''
  };

  function stored(fn) { try { return fn(window.localStorage); } catch (e) { return null; } }
  var savedLang = stored(function (s) { return s.getItem('teacher-library:admin-lang'); });
  if (LANGS.indexOf(savedLang) >= 0) S.lang = savedLang;

  function t(key) {
    var row = T[key];
    var s = row ? row[LANGS.indexOf(S.lang)] : key;
    for (var i = 1; i < arguments.length; i++) s = s.replace('{' + (i - 1) + '}', String(arguments[i]));
    return s;
  }

  // ---------------------------------------------------------------- small helpers
  function $(id) { return document.getElementById(id); }

  /** h('td', {class: 'n', text: 5}, child, ...): values always become text or attributes. */
  function h(tag, props) {
    var n = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = String(v);
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : String(v));
    });
    for (var i = 2; i < arguments.length; i++) add(n, arguments[i]);
    return n;
  }
  function add(parent, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { add(parent, k); }); return; }
    parent.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  var SVG = 'http://www.w3.org/2000/svg';
  function s(tag, attrs) {
    var n = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) n.appendChild(arguments[i]);
    return n;
  }

  function num(v) { return (Number(v) || 0).toLocaleString(LOCALE[S.lang]); }
  function some(v) { return Number(v) > 0 ? num(v) : ''; }   // a count in a dense table: nothing instead of 0
  var ZONE = 'Europe/Chisinau';
  function when(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return '—';
    return d.toLocaleString(LOCALE[S.lang], { timeZone: ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dayKey(ms) {       // "YYYY-MM-DD" in Moldova, the same day the server counts in
    return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  }
  function dayText(key) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(key || '');
    return m ? m[3] + '.' + m[2] + '.' + m[1] : '—';
  }
  function lastDays(n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push(dayKey(S.now - i * 86400000));
    return out;
  }
  function fold(v) { return String(v || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase(); }
  function pct(b, total) { return total ? Math.round(100 * b / total) + '%' : '—'; }

  async function api(path, opts) {
    var r = await fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, opts || {}));
    var body = null;
    try { body = await r.json(); } catch (e) { /* no body */ }
    if (r.status === 401) { var a = new Error('auth'); a.auth = true; throw a; }
    if (!r.ok) { var err = new Error((body && body.error) || 'http'); err.code = body && body.error; throw err; }
    return body;
  }

  var toastTimer = null;
  function toast(text) {
    var el = $('adm-toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4000);
  }

  function confirmBox(text, okLabel) {
    return new Promise(function (resolve) {
      var dlg = h('dialog', { class: 'adm-dialog adm-confirm' });
      var done = function (v) { dlg.close(); dlg.remove(); resolve(v); };
      add(dlg, [
        h('p', { text: text }),
        h('div', { class: 'adm-row-end' },
          h('button', { type: 'button', class: 'link-btn', text: t('cancel'), onclick: function () { done(false); } }),
          h('button', { type: 'button', class: 'btn adm-btn-danger', text: okLabel, onclick: function () { done(true); } }))
      ]);
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); done(false); });
      document.body.appendChild(dlg);
      dlg.showModal();
    });
  }

  function download(name, rows) {
    var cell = function (v) {
      var x = String(v === null || v === undefined ? '' : v);
      if (/^[=+\-@\t\r]/.test(x)) x = "'" + x;          // never a formula in a spreadsheet
      return /[",\r\n;]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
    };
    var text = '﻿' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n';
    var url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  // ---------------------------------------------------------------- data
  function lessonTitle(L) {
    return 'Unit ' + L.unit + ' · ' + (/l\d+$/.test(L.id) ? 'Lesson ' + L.lesson + '. ' : '') + (L.title || '');
  }
  function kindOf(item) {
    if (item.audio) return t('kindAudio');
    return item.ex.i ? t('kindInteractive') : t('kindKey');
  }
  function typeOf(item) {
    if (item.audio) return '';
    var key = 'type' + item.ex.type.charAt(0).toUpperCase() + item.ex.type.slice(1);
    return T[key] ? t(key) : item.ex.type;
  }
  function itemName(item) {
    return item.audio ? '🔊 ' + (item.audio.t || item.audio.id) : 'Ex. ' + item.ex.n;
  }
  /** Where an activity is, in words; an id the book no longer has is shown as it is. */
  function itemPlace(key) {
    var item = S.index[key];
    if (!item) return key.split('/').slice(1).join('/');
    return lessonTitle(item.L) + ' · ' + itemName(item);
  }

  function digest() {
    S.index = {};
    S.total = 0;
    S.books.forEach(function (b) {
      (b.lessons || []).forEach(function (L) {
        (L.ex || []).forEach(function (ex) { S.index[b.id + '/' + ex.id] = { book: b, L: L, ex: ex }; S.total++; });
        (L.audio || []).forEach(function (au) { S.index[b.id + '/' + au.id] = { book: b, L: L, audio: au }; });
      });
    });
    S.use = {};
    S.teachers.forEach(function (tch) {
      var x = { ex: {}, n: 0, o: 0, c: 0, k: 0, a: 0, days: (tch.act && tch.act.days) || {}, upd: (tch.act && tch.act.upd) || '' };
      var books = (tch.act && tch.act.books) || {};
      Object.keys(books).forEach(function (b) {
        var map = (books[b] && books[b].ex) || {};
        Object.keys(map).forEach(function (id) {
          var r = map[id] || {};
          var key = b + '/' + id;
          x.ex[key] = r;
          x.n++;
          x.o += r.o || 0; x.c += r.c || 0; x.k += r.k || 0; x.a += r.a || 0;
          var u = S.use[key] || (S.use[key] = { who: [], o: 0, c: 0, k: 0, a: 0, share: 0, scored: 0 });
          u.who.push({ t: tch, r: r });
          u.o += r.o || 0; u.c += r.c || 0; u.k += r.k || 0; u.a += r.a || 0;
          if (r.t) { u.share += (r.b || 0) / r.t; u.scored++; }
        });
      });
      tch.x = x;
    });
  }

  function actions(x) { return x.o + x.c + x.k + x.a; }
  function activeIn(x, days) { return days.some(function (d) { return x.days[d] > 0; }); }
  function who(tch) { return tch.name ? tch.name + ' · ' + tch.email : tch.email; }

  async function load() {
    var first = await api('/api/admin/data');
    var teachers = first.teachers || [];
    var cursor = first.cursor;
    while (cursor) {
      var page = await api('/api/admin/data?cursor=' + encodeURIComponent(cursor));
      teachers = teachers.concat(page.teachers || []);
      cursor = page.cursor;
    }
    S.demo = false;
    S.real = null;
    S.teachers = teachers;
    S.me = first.me || '';
    S.now = Date.parse(first.now) || Date.now();
    S.online = {};
    (first.online || []).forEach(function (e) { S.online[e] = true; });
    S.blocked = first.blocked || {};
    if (!S.books.length) {
      var list = [];
      try { list = await (await fetch('/assets/books.json', { cache: 'no-cache' })).json(); } catch (e) { /* no list: ids are shown as they are */ }
      for (var i = 0; i < list.length; i++) {
        try {
          var idx = await api('/admin-data/' + encodeURIComponent(list[i].id) + '.json');
          idx.title = list[i].title || idx.id;
          S.books.push(idx);
        } catch (e) { if (e.auth) throw e; }
      }
    }
    digest();
  }

  // ---------------------------------------------------------------- the example
  // "Show an example" fills the panel with made-up teachers so that a new, still empty panel
  // can be seen at work. Nothing is sent or saved: the made-up data lives in this page only,
  // a banner says so on every section, and one click brings the real data back. Actions that
  // would change real records (closing access, deleting, the password) and the CSV downloads
  // are not offered while it is on.
  function demoData() {
    var seed = 20;
    var rnd = function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    var int = function (a, b) { return a + Math.floor(rnd() * (b - a + 1)); };
    // [name, district, locality, lessons covered (0 = has not opened any exercise)]
    var people = [
      ['Maria P.', 'Comrat', 'Comrat', 9], ['Ana C.', 'Comrat', 'Congaz', 6], ['Ольга И.', 'Ceadîr-Lunga', 'Ceadîr-Lunga', 12],
      ['Diana T.', 'Ceadîr-Lunga', 'Copceac', 4], ['Irina K.', 'Vulcănești', 'Vulcănești', 7], ['Petru S.', 'Comrat', 'Chirsova', 3],
      ['Natalia C.', 'Comrat', 'Congaz', 0], ['Татьяна А.', 'Ceadîr-Lunga', 'Baurci', 5], ['Svetlana U.', 'Vulcănești', 'Etulia', 2],
      ['', 'Comrat', 'Beșalma', 0], ['', 'Ceadîr-Lunga', 'Tomai', 8], ['', '', '', 0], ['', '', '', 0], ['Liudmila C.', 'Comrat', 'Comrat', 0]
    ];
    var book = S.books[0] || { id: 'book', lessons: [] };
    var day = 86400000;
    var online = {}, teachers = [];
    people.forEach(function (p, n) {
      var email = 'example.teacher' + (n + 1) + '@example.com';
      var lastAgo = p[3] ? int(0, 5) : int(3, 25);
      var tch = {
        email: email, name: p[0], district: p[1], locality: p[2],
        geo: p[1] ? (rnd() < 0.5 ? 'Comrat, Găgăuzia, MD' : 'Chișinău, MD') : '',
        first: new Date(S.now - (lastAgo + int(5, 30)) * day - int(0, 8) * 3600000).toISOString(),
        last: new Date(S.now - lastAgo * day - int(1, 9) * 3600000).toISOString(),
        count: p[3] ? int(3, 16) : int(1, 2), act: null
      };
      if (p[3]) {
        var ex = {}, total = 0;
        var days = [];
        for (var d = 0; d < int(3, 9); d++) days.push(dayKey(S.now - (lastAgo + int(0, 22)) * day));
        (book.lessons || []).slice(0, p[3]).forEach(function (L) {
          (L.ex || []).forEach(function (e) {
            if (rnd() > 0.6) return;
            var r = { d: days[int(0, days.length - 1)] };
            if (e.i) {
              r.o = int(1, 3); r.c = int(1, 4); r.t = int(4, 8); r.b = int(Math.ceil(r.t / 2), r.t);
              if (rnd() < 0.3) r.k = 1;
            } else r.k = int(1, 2);
            total += (r.o || 0) + (r.c || 0) + (r.k || 0);
            ex[e.id] = r;
          });
          (L.audio || []).forEach(function (a) {
            if (rnd() > 0.5) return;
            var plays = int(1, 3);
            total += plays;
            ex[a.id] = { a: plays, d: days[int(0, days.length - 1)] };
          });
        });
        var perDay = {};
        days.forEach(function (k, i) { perDay[k] = (perDay[k] || 0) + Math.max(1, Math.round(total / days.length) + (i % 2 ? 3 : -3)); });
        var books = {};
        books[book.id] = { ex: ex };
        tch.act = { email: email, upd: tch.last, books: books, days: perDay };
        if (lastAgo === 0 && rnd() < 0.7) online[email] = true;
      }
      teachers.push(tch);
    });
    var blocked = {};
    blocked[teachers[12].email] = new Date(S.now - 4 * day).toISOString();
    return { teachers: teachers, online: online, blocked: blocked };
  }

  function setDemo(on) {
    if (on === S.demo) return;
    if (on) {
      S.real = { teachers: S.teachers, online: S.online, blocked: S.blocked };
      var made = demoData();
      S.teachers = made.teachers; S.online = made.online; S.blocked = made.blocked;
    } else if (S.real) {
      S.teachers = S.real.teachers; S.online = S.real.online; S.blocked = S.real.blocked;
      S.real = null;
    }
    S.demo = on;
    S.q = ''; S.district = ''; S.openEx = '';
    if ($('adm-dialog').open) $('adm-dialog').close();
    digest();
    render();
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- pieces of the page
  function tile(label, value, sub, extra) {
    return h('div', { class: 'adm-tile' + (extra ? ' ' + extra : '') },
      h('span', { class: 'adm-tile-label', text: label }),
      h('strong', { class: 'adm-tile-value', text: value }),
      sub ? h('span', { class: 'adm-tile-sub', text: sub }) : null);
  }

  function meter(value, max) {
    var w = max > 0 ? Math.max(value > 0 ? 3 : 0, Math.round(100 * value / max)) : 0;
    return h('span', { class: 'adm-meter', 'aria-hidden': 'true' }, h('span', { style: 'width:' + w + '%' }));
  }

  function table(head, rows, opts) {
    var o = opts || {};
    var thead = h('tr', {}, head.map(function (c) {
      var th = h('th', { class: c.n ? 'n' : null, scope: 'col' });
      if (c.sort) {
        var on = S.sort.key === c.sort;
        th.setAttribute('aria-sort', on ? (S.sort.dir > 0 ? 'ascending' : 'descending') : 'none');
        add(th, h('button', { type: 'button', class: 'adm-sort', text: c.label + (on ? (S.sort.dir > 0 ? ' ↑' : ' ↓') : ''), onclick: function () {
          S.sort = { key: c.sort, dir: on ? -S.sort.dir : (c.n ? -1 : 1) };
          render();
        } }));
      } else th.textContent = c.label;
      return th;
    }));
    return h('div', { class: 'adm-table-wrap' }, h('table', { class: 'adm-table' + (o.cls ? ' ' + o.cls : '') },
      o.caption ? h('caption', { class: 'visually-hidden', text: o.caption }) : null,
      h('thead', {}, thead), h('tbody', {}, rows)));
  }

  function statusBadges(tch) {
    return [
      S.blocked[tch.email] ? h('span', { class: 'adm-badge is-blocked', text: t('blocked') }) : null,
      S.online[tch.email] ? h('span', { class: 'adm-badge is-online', text: t('online') }) : null
    ];
  }

  /** Daily totals as thin bars: one series, so no legend; the numbers are on hover and focus. */
  function chart(days, values) {
    var W = 720, H = 190, padL = 34, padB = 24, padT = 10;
    var max = Math.max.apply(null, values.concat([1]));
    var top = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
    var step = (W - padL) / days.length;
    var bw = Math.max(4, step - 2);                      // 2px of surface between neighbours
    var y = function (v) { return padT + (H - padT - padB) * (1 - v / top); };
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'adm-chart', role: 'img', 'aria-label': t('chartTitle') });
    [0, top / 2, top].forEach(function (g) {
      svg.appendChild(s('line', { x1: padL, x2: W, y1: y(g), y2: y(g), class: 'adm-grid' }));
      var lab = s('text', { x: padL - 6, y: y(g) + 4, 'text-anchor': 'end', class: 'adm-axis' });
      lab.textContent = String(g);
      svg.appendChild(lab);
    });
    var tip = $('adm-tip');
    days.forEach(function (d, i) {
      var x = padL + i * step + (step - bw) / 2;
      var v = values[i];
      if (v > 0) {
        var hgt = Math.max(2, y(0) - y(v));
        var r = Math.min(4, bw / 2, hgt);
        var x2 = x + bw, yt = y(0) - hgt, yb = y(0);      // rounded at the data end, square at the baseline
        svg.appendChild(s('path', { class: 'adm-bar', d: 'M' + x + ',' + yb + 'V' + (yt + r) + 'Q' + x + ',' + yt + ' ' + (x + r) + ',' + yt +
          'H' + (x2 - r) + 'Q' + x2 + ',' + yt + ' ' + x2 + ',' + (yt + r) + 'V' + yb + 'Z' }));
      }
      if (i % 5 === 0 || i === days.length - 1) {
        var lx = s('text', { x: x + bw / 2, y: H - 6, 'text-anchor': i === days.length - 1 ? 'end' : 'middle', class: 'adm-axis' });
        lx.textContent = d.slice(8) + '.' + d.slice(5, 7);
        svg.appendChild(lx);
      }
      var hit = s('rect', { x: padL + i * step, y: padT, width: step, height: H - padT - padB, class: 'adm-hit', tabindex: 0,
        'aria-label': t('chartTip', dayText(d), num(v)) });
      var show = function () {
        tip.textContent = t('chartTip', dayText(d), num(v));
        tip.hidden = false;
        var box = hit.getBoundingClientRect();
        var left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, box.left + box.width / 2 - tip.offsetWidth / 2));
        tip.style.left = left + window.scrollX + 'px';
        tip.style.top = box.top + window.scrollY - tip.offsetHeight - 6 + 'px';
      };
      var hide = function () { tip.hidden = true; };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener('focus', show);
      hit.addEventListener('blur', hide);
      svg.appendChild(hit);
    });
    return svg;
  }

  // ---------------------------------------------------------------- places
  function places() {
    var groups = {};
    S.teachers.forEach(function (tch) {
      var key = fold(tch.district) + '|' + fold(tch.locality);
      var g = groups[key] || (groups[key] = { district: tch.district || '', locality: tch.locality || '', list: [], worked: 0, actions: 0, upd: '', geo: {} });
      g.list.push(tch);
      if (tch.x.n) g.worked++;
      g.actions += actions(tch.x);
      if (tch.x.upd > g.upd) g.upd = tch.x.upd;
      if (tch.geo) g.geo[tch.geo] = (g.geo[tch.geo] || 0) + 1;
    });
    return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      return (!a.district - !b.district) || a.district.localeCompare(b.district) || b.list.length - a.list.length || a.locality.localeCompare(b.locality);
    });
  }

  // ---------------------------------------------------------------- sections
  function viewOverview() {
    var week = lastDays(7), month = lastDays(30);
    var weekAgo = new Date(S.now - 7 * 86400000).toISOString();
    var fresh = S.teachers.filter(function (x) { return x.first && x.first > weekAgo; }).length;
    var active = S.teachers.filter(function (x) { return activeIn(x.x, week); }).length;
    var usedKeys = Object.keys(S.use).filter(function (k) { return S.index[k] && S.index[k].ex; });
    var checks = S.teachers.reduce(function (sum, x) { return sum + x.x.c; }, 0);
    var values = month.map(function (d) { return S.teachers.reduce(function (sum, x) { return sum + (Number(x.x.days[d]) || 0); }, 0); });
    var any = Object.keys(S.use).length > 0;

    var top = Object.keys(S.use).map(function (k) { return { key: k, u: S.use[k] }; })
      .sort(function (a, b) { return b.u.who.length - a.u.who.length || (b.u.o + b.u.c) - (a.u.o + a.u.c); }).slice(0, 8);
    var maxWho = top.length ? top[0].u.who.length : 0;
    var pl = places().filter(function (g) { return g.district || g.locality; }).sort(function (a, b) { return b.list.length - a.list.length; }).slice(0, 8);
    var maxPl = pl.length ? pl[0].list.length : 0;

    return [
      h('div', { class: 'adm-tiles' },
        tile(t('tileTeachers'), num(S.teachers.length), t('tileNew', num(fresh))),
        tile(t('tileOnline'), num(Object.keys(S.online).length), null, 'is-online'),
        tile(t('tileActive'), num(active)),
        tile(t('tileUsed'), num(usedKeys.length), t('tileOf', num(S.total))),
        tile(t('tileChecks'), num(checks), t('tileChecksSub'))),
      h('section', { class: 'adm-block' },
        h('h2', { text: t('chartTitle') }),
        h('p', { class: 'adm-sub', text: any ? t('chartSub') : t('noUsageYet') }),
        any ? chart(month, values) : null),
      h('div', { class: 'adm-two' },
        h('section', { class: 'adm-block' },
          h('div', { class: 'adm-block-head' }, h('h2', { text: t('topPlaces') }), tabLink('places')),
          pl.length ? table([{ label: t('colLocality') }, { label: t('colDistrict') }, { label: t('colTeachers'), n: true }],
            pl.map(function (g) {
              return h('tr', {}, h('td', { text: g.locality || '—' }), h('td', { text: g.district || '—' }),
                h('td', { class: 'n' }, meter(g.list.length, maxPl), num(g.list.length)));
            })) : h('p', { class: 'adm-empty', text: t('nobody') })),
        h('section', { class: 'adm-block' },
          h('div', { class: 'adm-block-head' }, h('h2', { text: t('topExercises') }), tabLink('exercises')),
          top.length ? table([{ label: t('colEx') }, { label: t('colTeachers'), n: true }, { label: t('colChecked'), n: true }],
            top.map(function (x) {
              return h('tr', {}, h('td', { text: itemPlace(x.key) }),
                h('td', { class: 'n' }, meter(x.u.who.length, maxWho), num(x.u.who.length)), h('td', { class: 'n', text: num(x.u.c) }));
            })) : h('p', { class: 'adm-empty', text: t('noUsageYet') })))
    ];
  }

  function tabLink(tab) {
    return h('button', { type: 'button', class: 'adm-link', text: t('seeAll') + ' →', onclick: function () { S.tab = tab; render(); } });
  }

  var SORTS = {
    email: function (x) { return x.email; },
    district: function (x) { return fold(x.district) || '￿'; },
    locality: function (x) { return fold(x.locality) || '￿'; },
    last: function (x) { return x.last || ''; },
    first: function (x) { return x.first || ''; },
    count: function (x) { return Number(x.count) || 0; },
    used: function (x) { return x.x.n; },
    checks: function (x) { return x.x.c; },
    upd: function (x) { return x.x.upd || ''; }
  };

  function filteredTeachers() {
    var q = fold(S.q);
    var list = S.teachers.filter(function (x) {
      if (S.district === '-' ? x.district : (S.district && fold(x.district) !== S.district)) return false;
      return !q || fold([x.email, x.name, x.district, x.locality, x.geo].join(' ')).indexOf(q) >= 0;
    });
    var get = SORTS[S.sort.key] || SORTS.last;
    return list.sort(function (a, b) {
      var va = get(a), vb = get(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * S.sort.dir || a.email.localeCompare(b.email);
    });
  }

  function viewTeachers() {
    var districts = {};
    S.teachers.forEach(function (x) { if (x.district) districts[fold(x.district)] = x.district; });
    var list = filteredTeachers();
    var search = h('input', { type: 'search', class: 'adm-input', id: 'adm-q', placeholder: t('search'), 'aria-label': t('search'), value: S.q, oninput: function (e) {
      S.q = e.target.value;
      render();
      var again = $('adm-q');
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    } });
    var select = h('select', { class: 'adm-input', 'aria-label': t('colDistrict'), onchange: function (e) { S.district = e.target.value; render(); } },
      h('option', { value: '', text: t('allDistricts') }),
      Object.keys(districts).sort().map(function (k) { return h('option', { value: k, text: districts[k], selected: S.district === k }); }),
      h('option', { value: '-', text: '— ' + t('notSaid'), selected: S.district === '-' }));

    var rows = list.map(function (x) {
      return h('tr', { class: S.blocked[x.email] ? 'is-off' : null },
        h('td', {}, h('button', { type: 'button', class: 'adm-who', onclick: function () { openTeacher(x); } },
          h('strong', { text: x.name || x.email }), x.name ? h('span', { text: x.email }) : null), statusBadges(x)),
        h('td', { text: x.district || '—' }),
        h('td', { text: x.locality || '—' }),
        h('td', { class: 'adm-dim', text: x.geo || '—' }),
        h('td', { text: when(x.last) }),
        h('td', { class: 'n', text: num(x.count) }),
        h('td', { class: 'n', text: num(x.x.n) }),
        h('td', { class: 'n', text: num(x.x.c) }),
        h('td', { text: when(x.x.upd) }));
    });

    return [
      h('div', { class: 'adm-tools' }, search, select,
        h('span', { class: 'adm-count', text: t('shown', num(list.length), num(S.teachers.length)) }),
        S.demo ? null : h('button', { type: 'button', class: 'link-btn', text: t('csv'), onclick: teachersCsv })),
      list.length ? table([
        { label: t('colTeacher'), sort: 'email' }, { label: t('colDistrict'), sort: 'district' }, { label: t('colLocality'), sort: 'locality' },
        { label: t('colGeo') }, { label: t('colLast'), sort: 'last', n: false }, { label: t('colLogins'), sort: 'count', n: true },
        { label: t('colUsed'), sort: 'used', n: true }, { label: t('colChecks'), sort: 'checks', n: true }, { label: t('colActive'), sort: 'upd' }
      ], rows, { caption: t('tabTeachers') }) : h('p', { class: 'adm-empty', text: S.teachers.length ? t('nothingFound') : t('nobody') })
    ];
  }

  function teachersCsv() {
    var rows = [['email', 'name', 'district', 'locality', 'network place', 'first sign-in', 'last sign-in', 'sign-ins', 'exercises used', 'opened', 'checked', 'answers shown', 'audio played', 'last activity', 'access']];
    filteredTeachers().forEach(function (x) {
      rows.push([x.email, x.name || '', x.district || '', x.locality || '', x.geo || '', x.first || '', x.last || '', x.count || 0,
        x.x.n, x.x.o, x.x.c, x.x.k, x.x.a, x.x.upd || '', S.blocked[x.email] ? 'closed' : 'open']);
    });
    download('teachers.csv', rows);
  }

  function usageCsv() {
    var rows = [['email', 'name', 'district', 'locality', 'book', 'unit', 'lesson', 'exercise', 'page', 'kind', 'opened', 'checked', 'best correct', 'best of', 'answers shown', 'audio played', 'last day']];
    S.teachers.forEach(function (x) {
      Object.keys(x.x.ex).sort().forEach(function (key) {
        var r = x.x.ex[key], item = S.index[key];
        rows.push([x.email, x.name || '', x.district || '', x.locality || '', key.split('/')[0],
          item ? item.L.unit : '', item ? item.L.title : '', item ? (item.audio ? 'audio: ' + (item.audio.t || item.audio.id) : item.ex.n) : key.split('/').slice(1).join('/'),
          item && item.ex ? item.ex.p : '', item ? (item.audio ? 'text audio' : item.ex.type) : '',
          r.o || 0, r.c || 0, r.t ? r.b || 0 : '', r.t || '', r.k || 0, r.a || 0, r.d || '']);
      });
    });
    download('exercise-usage.csv', rows);
  }

  function viewExercises() {
    var units = {};
    S.books.forEach(function (b) { (b.lessons || []).forEach(function (L) { units[L.unit] = true; }); });
    var select = h('select', { class: 'adm-input', 'aria-label': t('allUnits'), onchange: function (e) { S.unit = e.target.value; render(); } },
      h('option', { value: '', text: t('allUnits') }),
      Object.keys(units).map(Number).sort(function (a, b) { return a - b; }).map(function (u) {
        return h('option', { value: String(u), text: 'Unit ' + u, selected: S.unit === String(u) });
      }));
    var only = h('label', { class: 'adm-check' },
      h('input', { type: 'checkbox', checked: S.onlyUsed, onchange: function (e) { S.onlyUsed = e.target.checked; render(); } }), t('onlyUsed'));
    var out = [h('div', { class: 'adm-tools' }, select, only, h('span', { class: 'adm-count' }),
      S.demo ? null : h('button', { type: 'button', class: 'link-btn', text: t('usageCsv'), onclick: usageCsv }))];
    var teachersN = Math.max(1, S.teachers.length);
    var shownAny = false;

    S.books.forEach(function (b) {
      (b.lessons || []).forEach(function (L) {
        if (S.unit && String(L.unit) !== S.unit) return;
        var items = (L.ex || []).map(function (ex) { return { key: b.id + '/' + ex.id, item: S.index[b.id + '/' + ex.id] }; })
          .concat((L.audio || []).map(function (au) { return { key: b.id + '/' + au.id, item: S.index[b.id + '/' + au.id] }; }));
        if (S.onlyUsed) items = items.filter(function (x) { return S.use[x.key]; });
        if (!items.length) return;
        shownAny = true;
        var rows = [];
        items.forEach(function (x) {
          var u = S.use[x.key], it = x.item, open = S.openEx === x.key;
          rows.push(h('tr', { class: (u ? 'is-used' : 'is-unused') + (open ? ' is-open' : '') },
            h('td', {}, u ? h('button', { type: 'button', class: 'adm-who', 'aria-expanded': String(open), onclick: function () { S.openEx = open ? '' : x.key; render(); } },
              h('strong', { text: itemName(it) })) : h('strong', { text: itemName(it) })),
            h('td', { class: 'n', text: it.ex && it.ex.p !== null && it.ex.p !== undefined ? it.ex.p : '' }),
            h('td', { class: 'adm-dim' }, kindOf(it), typeOf(it) ? ' · ' + typeOf(it) : ''),
            h('td', {}, it.ex && it.ex.t ? h('span', { class: 'adm-instr', title: it.ex.t, text: it.ex.t }) : null),
            h('td', { class: 'n' }, meter(u ? u.who.length : 0, teachersN), num(u ? u.who.length : 0)),
            h('td', { class: 'n', text: u ? some(u.o) : '' }),
            h('td', { class: 'n', text: u ? some(u.c) : '' }),
            h('td', { class: 'n', text: u && u.scored ? Math.round(100 * u.share / u.scored) + '%' : '' }),
            h('td', { class: 'n', text: u ? some(u.k) : '' }),
            h('td', { class: 'n', text: u ? some(u.a) : '' })));
          if (u && open) {
            rows.push(h('tr', { class: 'adm-sub-row' }, h('td', { colspan: 10 },
              h('p', { class: 'adm-sub-title', text: t('whoUsed') + ': ' + u.who.length }),
              h('ul', { class: 'adm-who-list' }, u.who.slice().sort(function (a, c) { return (c.r.c || 0) - (a.r.c || 0); }).map(function (w) {
                return h('li', {},
                  h('button', { type: 'button', class: 'adm-link', text: who(w.t), onclick: function () { openTeacher(w.t); } }),
                  h('span', { class: 'adm-dim', text: ' — ' + [w.t.locality, w.t.district].filter(Boolean).join(', ') }),
                  h('span', { text: [['colOpened', w.r.o], ['colChecked', w.r.c], ['colKey', w.r.k], ['colAudio', w.r.a]]
                    .filter(function (p) { return p[1] > 0; })
                    .map(function (p) { return ' · ' + t(p[0]).toLowerCase() + ' ' + num(p[1]); }).join('') +
                    (w.r.t ? ' · ' + t('colBest').toLowerCase() + ' ' + w.r.b + '/' + w.r.t : '') + ' · ' + dayText(w.r.d) }));
              })))));
          }
        });
        out.push(h('section', { class: 'adm-block' },
          h('h2', { class: 'adm-lesson', text: lessonTitle(L) }),
          table([{ label: t('colEx') }, { label: t('colPage'), n: true }, { label: t('colKind') }, { label: '' },
            { label: t('colTeachers'), n: true }, { label: t('colOpened'), n: true }, { label: t('colChecked'), n: true },
            { label: t('colAvg'), n: true }, { label: t('colKey'), n: true }, { label: t('colAudio'), n: true }], rows, { cls: 'adm-ex' })));
      });
    });
    if (!shownAny) out.push(h('p', { class: 'adm-empty', text: S.onlyUsed ? t('noUsageYet') : t('nothingFound') }));
    return out;
  }

  function viewPlaces() {
    var list = places();
    var max = list.reduce(function (m, g) { return Math.max(m, g.list.length); }, 0);
    return [
      h('p', { class: 'adm-sub', text: t('placesLead') }),
      list.length ? table([{ label: t('colDistrict') }, { label: t('colLocality') }, { label: t('colTeachers'), n: true },
        { label: t('colWorked'), n: true }, { label: t('colActions'), n: true }, { label: t('colActive') }, { label: t('colGeo') }],
        list.map(function (g) {
          var unknown = !g.district && !g.locality;
          return h('tr', { class: unknown ? 'is-unused' : null },
            h('td', { text: g.district || '—' }),
            h('td', {}, h('button', { type: 'button', class: 'adm-link', text: unknown ? t('notSaid') : (g.locality || '—'), onclick: function () {
              S.tab = 'teachers'; S.q = g.locality || ''; S.district = unknown ? '-' : fold(g.district); render();
            } })),
            h('td', { class: 'n' }, meter(g.list.length, max), num(g.list.length)),
            h('td', { class: 'n', text: num(g.worked) }),
            h('td', { class: 'n', text: num(g.actions) }),
            h('td', { text: when(g.upd) }),
            h('td', { class: 'adm-dim', text: Object.keys(g.geo).sort(function (a, b) { return g.geo[b] - g.geo[a]; }).slice(0, 2).join('; ') || '—' }));
        }), { caption: t('tabPlaces') }) : h('p', { class: 'adm-empty', text: t('nobody') })
    ];
  }

  function field(label, input) {
    return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), input);
  }

  function viewSettings() {
    if (S.demo) return [h('p', { class: 'adm-empty', text: t('demoSettings') })];
    var cur = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, required: true });
    var next = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200, minlength: 10, required: true });
    var again = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200, minlength: 10, required: true });
    var msg = h('p', { class: 'adm-form-msg', role: 'alert', hidden: true });
    var say = function (text, ok) { msg.textContent = text; msg.hidden = false; msg.classList.toggle('is-ok', !!ok); };
    var form = h('form', { class: 'adm-form', novalidate: true, onsubmit: async function (e) {
      e.preventDefault();
      if (next.value !== again.value) { say(t('pwErrSame')); again.focus(); return; }
      if (next.value.length < 10) { say(t('pwErrShort')); next.focus(); return; }
      try {
        await act({ action: 'password', current: cur.value, next: next.value });
        cur.value = next.value = again.value = '';
        say(t('pwDone'), true);
      } catch (err) {
        say(err.code === 'current' ? t('pwErrCurrent') : err.code === 'short' ? t('pwErrShort') : err.code === 'long' ? t('pwErrLong') : err.code === 'rate' ? t('errRate') : t('failed'));
      }
    } }, field(t('pwCurrent'), cur), field(t('pwNew'), next), field(t('pwRepeat'), again), msg,
      h('button', { type: 'submit', class: 'btn', text: t('pwSave') }));

    var blocked = Object.keys(S.blocked).sort();
    var addInput = h('input', { type: 'email', class: 'adm-input', placeholder: 'name@school.md', 'aria-label': t('setBlockAdd'), maxlength: 254 });
    var addForm = h('form', { class: 'adm-tools', novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var email = addInput.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { toast(t('errEmail')); addInput.focus(); return; }
      setAccess(email, true);
    } }, addInput, h('button', { type: 'submit', class: 'link-btn', text: t('block') }));

    return [
      h('section', { class: 'adm-block adm-narrow' },
        h('p', { class: 'adm-sub' }, t('setAccount') + ' ', h('strong', { text: S.me })),
        h('h2', { text: t('setPwTitle') }), h('p', { class: 'adm-sub', text: t('setPwLead') }), form),
      h('section', { class: 'adm-block' },
        h('h2', { text: t('setBlockedTitle') }), h('p', { class: 'adm-sub', text: t('setBlockedLead') }),
        blocked.length ? table([{ label: t('email') }, { label: t('colSince') }, { label: '' }], blocked.map(function (email) {
          return h('tr', {}, h('td', { text: email }), h('td', { text: when(S.blocked[email]) }),
            h('td', { class: 'n' }, h('button', { type: 'button', class: 'link-btn', text: t('unblock'), onclick: function () { setAccess(email, false); } })));
        })) : h('p', { class: 'adm-empty', text: t('setBlockedNone') }),
        h('p', { class: 'adm-sub adm-gap', text: t('setBlockAdd') }), addForm),
      h('section', { class: 'adm-block adm-narrow' }, h('h2', { text: t('setCodeTitle') }), h('p', { class: 'adm-sub', text: t('setCodeLead') }))
    ];
  }

  // ---------------------------------------------------------------- one teacher
  function openTeacher(tch) {
    var dlg = $('adm-dialog');
    dlg.textContent = '';
    var off = !!S.blocked[tch.email];
    var meta = [[t('name'), tch.name], [t('colDistrict'), tch.district], [t('colLocality'), tch.locality], [t('colGeo'), tch.geo],
      [t('colFirst'), when(tch.first)], [t('colLast'), when(tch.last)], [t('colLogins'), num(tch.count)], [t('colActive'), when(tch.x.upd)]];
    var byLesson = {};
    var order = [];
    Object.keys(tch.x.ex).forEach(function (key) {
      var item = S.index[key];
      var title = item ? lessonTitle(item.L) : '—';
      if (!byLesson[title]) { byLesson[title] = []; order.push({ title: title, at: item ? item.L.unit * 100 + item.L.lesson : 99999 }); }
      byLesson[title].push({ key: key, item: item, r: tch.x.ex[key] });
    });
    order.sort(function (a, b) { return a.at - b.at; });

    add(dlg, [
      h('div', { class: 'adm-dialog-head' },
        h('div', {}, h('h2', { text: tch.name || tch.email }), tch.name ? h('p', { class: 'adm-sub', text: tch.email }) : null, h('p', {}, statusBadges(tch))),
        h('button', { type: 'button', class: 'link-btn', text: t('close'), onclick: function () { dlg.close(); } })),
      h('dl', { class: 'adm-meta' }, meta.map(function (m) { return h('div', {}, h('dt', { text: m[0] }), h('dd', { text: m[1] || '—' })); })),
      h('div', { class: 'adm-tiles is-small' },
        tile(t('colUsed'), num(tch.x.n)), tile(t('colOpened'), num(tch.x.o)), tile(t('colChecked'), num(tch.x.c)),
        tile(t('colKey'), num(tch.x.k)), tile(t('colAudio'), num(tch.x.a))),
      h('h3', { text: t('usedTitle') }),
      order.length ? order.map(function (o) {
        return h('section', { class: 'adm-block' }, h('h4', { class: 'adm-lesson', text: o.title }),
          table([{ label: t('colEx') }, { label: t('colKind') }, { label: t('colOpened'), n: true }, { label: t('colChecked'), n: true },
            { label: t('colBest'), n: true }, { label: t('colKey'), n: true }, { label: t('colAudio'), n: true }, { label: t('colDay') }],
            byLesson[o.title].sort(function (a, b) { return a.key.localeCompare(b.key, undefined, { numeric: true }); }).map(function (x) {
              return h('tr', {},
                h('td', {}, h('strong', { text: x.item ? itemName(x.item) : x.key.split('/').slice(1).join('/') }),
                  x.item && x.item.ex && x.item.ex.t ? h('span', { class: 'adm-instr', text: x.item.ex.t }) : null),
                h('td', { class: 'adm-dim', text: x.item ? kindOf(x.item) : '' }),
                h('td', { class: 'n', text: some(x.r.o) }), h('td', { class: 'n', text: some(x.r.c) }),
                h('td', { class: 'n', text: x.r.t ? x.r.b + ' / ' + x.r.t + ' (' + pct(x.r.b, x.r.t) + ')' : '' }),
                h('td', { class: 'n', text: some(x.r.k) }), h('td', { class: 'n', text: some(x.r.a) }), h('td', { text: dayText(x.r.d) }));
            }), { cls: 'adm-ex' }));
      }) : h('p', { class: 'adm-empty', text: t('usedNone') }),
      S.demo ? null : h('div', { class: 'adm-row-end adm-danger-zone' },
        h('button', { type: 'button', class: 'link-btn', text: off ? t('unblock') : t('block'), onclick: async function () {
          if (!off && !(await confirmBox(t('askBlock', tch.email), t('block')))) return;
          if (await setAccess(tch.email, !off)) dlg.close();
        } }),
        h('button', { type: 'button', class: 'link-btn adm-danger', text: t('remove'), onclick: async function () {
          if (!(await confirmBox(t('askRemove', tch.email), t('remove')))) return;
          try {
            await act({ action: 'delete', email: tch.email });
            S.teachers = S.teachers.filter(function (x) { return x !== tch; });
            delete S.online[tch.email];
            digest();
            dlg.close();
            render();
            toast(t('doneRemove'));
          } catch (e) { toast(t('failed')); }
        } }))
    ]);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  async function act(body) {
    try {
      return await api('/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) {
      if (e.auth) { showSignin(); }
      throw e;
    }
  }

  async function setAccess(email, closed) {
    try {
      var out = await act({ action: closed ? 'block' : 'unblock', email: email });
      S.blocked = out.blocked || {};
      if (closed) delete S.online[email];
      render();
      toast(closed ? t('doneBlock') : t('doneUnblock'));
      return true;
    } catch (e) {
      toast(e.code === 'self' ? t('errSelf') : e.code === 'email' ? t('errEmail') : t('failed'));
      return false;
    }
  }

  // ---------------------------------------------------------------- the page
  var TABS = [['overview', 'tabOverview', viewOverview], ['teachers', 'tabTeachers', viewTeachers], ['exercises', 'tabExercises', viewExercises],
    ['places', 'tabPlaces', viewPlaces], ['settings', 'tabSettings', viewSettings]];

  function words() {
    document.documentElement.lang = S.lang;
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (el) { el.textContent = t(el.getAttribute('data-t')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lang]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === S.lang)); });
  }

  function render() {
    words();
    if (!S.ready) return;
    var tabs = $('adm-tabs');
    tabs.textContent = '';
    TABS.forEach(function (tab) {
      var on = S.tab === tab[0];
      var label = t(tab[1]) + (tab[0] === 'teachers' ? ' · ' + S.teachers.length : '');
      if (S.demo && tab[0] === 'settings') return;
      tabs.appendChild(h('button', { type: 'button', role: 'tab', class: 'adm-tab', 'aria-selected': String(on), text: label, onclick: function () {
        if (S.tab === tab[0]) return;
        S.tab = tab[0];
        render();
        window.scrollTo(0, 0);
      } }));
    });
    $('adm-demo').firstElementChild.textContent = S.demo ? t('demoHide') : t('demoShow');
    $('adm-demo').setAttribute('aria-pressed', String(S.demo));
    $('adm-demo-banner').hidden = !S.demo;
    $('adm-demo-text').textContent = t('demoBanner');
    $('adm-demo-mark').textContent = t('demoMark');
    document.body.classList.toggle('is-demo', S.demo);
    document.body.style.setProperty('--demo-mark', JSON.stringify(t('demoMark')));
    if (S.demo && S.tab === 'settings') S.tab = 'overview';
    var view = $('adm-view');
    view.textContent = '';
    $('adm-tip').hidden = true;
    var current = TABS.filter(function (x) { return x[0] === S.tab; })[0] || TABS[0];
    add(view, current[2]());
  }

  function showSignin(err) {
    S.ready = false;
    $('adm-wait').hidden = true;
    $('adm-panel').hidden = true;
    $('adm-out').hidden = true;
    if ($('adm-dialog').open) $('adm-dialog').close();
    $('adm-signin').hidden = false;
    var key = { pass: 'errPass', rate: 'errRate', off: 'errOff', later: 'errLater' }[err];
    $('adm-alert').hidden = !key;
    if (key) { $('adm-alert-text').setAttribute('data-t', key); $('adm-alert-text').textContent = t(key); }
    var email = $('adm-email');
    var saved = stored(function (st) { return st.getItem('teacher-library:admin-email'); });
    if (saved && !email.value) email.value = saved;
    (email.value ? $('adm-password') : email).focus();
  }

  async function start(quiet) {
    if (!quiet) { $('adm-wait').hidden = false; $('adm-wait').setAttribute('data-t', 'loading'); $('adm-wait').textContent = t('loading'); }
    try {
      await load();
      S.ready = true;
      $('adm-wait').hidden = true;
      $('adm-signin').hidden = true;
      $('adm-panel').hidden = false;
      $('adm-out').hidden = false;
      render();
    } catch (e) {
      if (e.auth) {
        showSignin(new URLSearchParams(location.search).get('err'));
        if (history.replaceState && location.search) history.replaceState(null, '', location.pathname);
        return;
      }
      $('adm-wait').hidden = false;
      $('adm-wait').setAttribute('data-t', 'errLoad');
      $('adm-wait').textContent = t('errLoad');
      $('adm-panel').hidden = !S.ready;
      if (!S.ready) { $('adm-out').hidden = false; }
    }
    if (history.replaceState && location.search) history.replaceState(null, '', location.pathname);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-lang]'), function (b) {
    b.addEventListener('click', function () {
      S.lang = b.getAttribute('data-lang');
      stored(function (st) { st.setItem('teacher-library:admin-lang', S.lang); });
      render();
    });
  });
  $('adm-demo').addEventListener('click', function () { setDemo(!S.demo); });
  $('adm-refresh').addEventListener('click', function () { start(true).then(function () { if (S.ready) toast(when(new Date(S.now).toISOString())); }); });
  $('adm-toggle').addEventListener('click', function () {
    var input = $('adm-password');
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    this.setAttribute('aria-pressed', String(show));
    input.focus();
  });
  $('adm-form').addEventListener('submit', function (e) {
    var email = $('adm-email'), pw = $('adm-password');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) { e.preventDefault(); email.setAttribute('aria-invalid', 'true'); email.focus(); return; }
    if (!pw.value) { e.preventDefault(); pw.setAttribute('aria-invalid', 'true'); pw.focus(); return; }
    stored(function (st) { st.setItem('teacher-library:admin-email', email.value.trim().toLowerCase()); });
    $('adm-submit').disabled = true;
    $('adm-submit').firstElementChild.textContent = t('signingIn');
  });
  window.addEventListener('pageshow', function () {
    $('adm-submit').disabled = false;
    $('adm-submit').firstElementChild.textContent = t('signIn');
  });
  $('adm-dialog').addEventListener('click', function (e) { if (e.target === this) this.close(); });   // a click on the backdrop

  words();
  start();
})();
