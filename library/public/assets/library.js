/* "My books": one card per entry of /assets/books.json. Covers and book files are served
   through the sign-in guard, so they only load for a signed-in teacher. */
(function () {
  'use strict';

  var list = document.getElementById('books');
  var ICON = {
    audio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
    board: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="11" rx="1.5"/><path d="M12 15.5v4M8.5 19.5h7"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 6.5 18 12l-5.5 5.5"/></svg>',
    soon: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 12.5c5.3-2.1 10.7-1.9 16 1.6 5.3-3.5 10.7-3.7 16-1.6v22c-5.3-2.1-10.7-1.9-16 1.6-5.3-3.5-10.7-3.7-16-1.6z"/><path d="M24 14.1v22"/></svg>'
  };

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function abs(href) { return new URL(href, location.origin + '/').pathname; }

  function card(b) {
    var li = node('li', 'book');
    var href = abs(b.href);

    var cover = node('a', 'cover');
    cover.href = href;
    cover.tabIndex = -1;
    cover.setAttribute('aria-hidden', 'true');
    var img = node('img');
    img.src = abs(b.cover);
    img.alt = '';
    img.decoding = 'async';
    img.width = 158;
    img.height = 205;
    img.onerror = function () { img.remove(); };
    cover.appendChild(img);
    li.appendChild(cover);

    var body = node('div', 'book-body');
    var level = /Level\s+([A-Z])/.exec(b.level || '');
    if (level) {
      var badge = node('span', 'badge');
      badge.appendChild(node('b', '', level[1]));
      badge.appendChild(document.createTextNode('Interactive e-book'));
      body.appendChild(badge);
    }
    body.appendChild(node('h2', '', b.title));
    if (b.level) body.appendChild(node('p', 'level', b.level));
    if (b.by) body.appendChild(node('p', 'by', b.by));
    var feats = node('ul', 'feats');
    feats.innerHTML = '<li>' + ICON.audio + 'Audio</li><li>' + ICON.tasks + 'Interactive exercises</li><li>' + ICON.board + 'Classroom board</li>';
    body.appendChild(feats);
    var open = node('div', 'open');
    var a = node('a', 'btn');
    a.href = href;
    a.innerHTML = '<span>Open <span class="tr">· Открыть · Deschide</span></span>' + ICON.arrow;
    a.setAttribute('aria-label', 'Open ' + b.title);
    open.appendChild(a);
    li.appendChild(body);
    li.appendChild(open);
    return li;
  }

  function soon() {
    var li = node('li', 'book-soon');
    li.innerHTML = '<div>' + ICON.soon + '<strong>More books coming soon</strong>Скоро новые книги · În curând mai multe cărți</div>';
    return li;
  }

  fetch('/assets/books.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (books) {
      list.textContent = '';
      books.forEach(function (b) { list.appendChild(card(b)); });
      list.appendChild(soon());
    })
    .catch(function () {
      document.getElementById('books-status').textContent =
        'Could not load the list of books. Please reload the page. · Не удалось загрузить список книг. · Lista cărților nu s-a încărcat.';
    });
})();
