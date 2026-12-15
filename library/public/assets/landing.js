/* Sign-in page extras: the typed greeting, the "Word of the day" index card and the book preview.
   The form itself is handled by login.js and works without any of this. */
import { randomWordIndex, stepIndex } from './lib.js';
import { WORDS } from './words.js';

const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

// ------------------------------------------------------------------ greeting
function greeting() {
  const host = document.querySelector('[data-greet]');
  if (!host) return;
  const text = host.querySelector('.greet-text');
  const PHRASES = [['Welcome, teacher!', 'en'], ['Добро пожаловать!', 'ru'], ['Bine ați venit!', 'ro']];
  if (reduce.matches) { text.textContent = PHRASES[0][0]; host.classList.add('is-still'); return; }
  let i = 0, n = 0, deleting = false;
  text.textContent = '';
  function tick() {
    const [phrase, lang] = PHRASES[i];
    text.lang = lang;
    if (!deleting) {
      n++;
      text.textContent = phrase.slice(0, n);
      if (n >= phrase.length) { deleting = true; host.classList.add('is-holding'); return setTimeout(tick, 2600); }
      return setTimeout(tick, 55 + Math.random() * 45);
    }
    host.classList.remove('is-holding');
    n--;
    text.textContent = phrase.slice(0, n);
    if (n <= 0) { deleting = false; i = (i + 1) % PHRASES.length; return setTimeout(tick, 380); }
    return setTimeout(tick, 26);
  }
  setTimeout(tick, 500);
}

// ------------------------------------------------------------------ word of the day
function wordOfTheDay() {
  const box = document.querySelector('[data-wotd]');
  if (!box) return;
  const flip = box.querySelector('.wotd-flip');
  const front = box.querySelector('.wotd-front');
  const back = box.querySelector('.wotd-back');
  const say = box.querySelector('.wotd-say');
  const next = document.querySelector('.wotd-next');
  const live = document.getElementById('wotd-live');
  // a new random word on every visit, never the one shown last time
  const LAST = 'wotd-last';
  let previous = null;
  try { previous = parseInt(localStorage.getItem(LAST), 10); } catch (_) { /* storage blocked */ }
  const start = randomWordIndex(WORDS.length, previous);
  try { localStorage.setItem(LAST, String(start)); } catch (_) { /* storage blocked */ }
  let step = 0;

  function q(sel) { return box.querySelector(sel); }
  function render() {
    const e = WORDS[stepIndex(start, WORDS.length, step)];
    q('.wotd-word').textContent = e.w;
    q('.wotd-ipa').textContent = e.ipa;
    q('.wotd-pos').textContent = e.pos;
    q('.wotd-ru').textContent = e.ru;
    q('.wotd-ro').textContent = e.ro;
    // the example with the word itself marked
    const ex = q('.wotd-ex');
    ex.textContent = '';
    const at = e.ex.toLowerCase().indexOf(e.w.toLowerCase());
    ex.append('“' + e.ex.slice(0, at));
    const mark = document.createElement('mark');
    mark.textContent = e.ex.slice(at, at + e.w.length);
    ex.append(mark, e.ex.slice(at + e.w.length) + '”');
    q('.wotd-from').textContent = 'English 8 · Unit ' + e.unit;
    if (say) say.setAttribute('aria-label', 'Listen: ' + e.w);
    box.dataset.word = e.w;
  }
  function setFlipped(on) {
    box.classList.toggle('is-flipped', on);
    flip.setAttribute('aria-pressed', String(on));
    front.setAttribute('aria-hidden', String(on));
    back.setAttribute('aria-hidden', String(!on));
    if (on) live.textContent = box.dataset.word + ': ' + q('.wotd-ru').textContent + ' · ' + q('.wotd-ro').textContent;
  }

  render();
  setFlipped(false);
  box.closest('.side-word').hidden = false;

  flip.addEventListener('click', function () { setFlipped(!box.classList.contains('is-flipped')); });
  next.addEventListener('click', function () {
    step++;
    const swap = function () { render(); setFlipped(false); };
    if (reduce.matches) return swap();
    box.classList.add('is-turning');
    setTimeout(function () { swap(); box.classList.remove('is-turning'); }, 180);
  });

  // pronunciation with the browser's own English voice (nothing to download)
  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') { say.hidden = true; return; }
  function voice() {
    const all = synth.getVoices();
    return all.find(function (v) { return /^en[-_]GB/i.test(v.lang); })
      || all.find(function (v) { return /^en[-_]US/i.test(v.lang); })
      || all.find(function (v) { return /^en/i.test(v.lang); });
  }
  say.addEventListener('click', function () {
    const u = new SpeechSynthesisUtterance(box.dataset.word);
    const v = voice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
    u.rate = 0.85;
    synth.cancel();
    say.classList.add('is-speaking');
    u.onend = u.onerror = function () { say.classList.remove('is-speaking'); };
    synth.speak(u);
  });
}

// ------------------------------------------------------------------ book preview
function bookPreview() {
  const book = document.querySelector('.book3d');
  if (!book) return;
  book.addEventListener('click', function () {
    // the book opens after signing in: take the teacher to the form
    const email = document.getElementById('email');
    const code = document.getElementById('code');
    const target = email.value.trim() ? code : email;
    const card = document.querySelector('.login .card');
    card.classList.remove('is-called');
    void card.offsetWidth;
    card.classList.add('is-called');
    if (window.matchMedia('(max-width: 1179px)').matches) {
      card.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
      setTimeout(function () { target.focus({ preventScroll: true }); }, reduce.matches ? 0 : 450);
    } else {
      target.focus();
    }
  });
}

greeting();
wordOfTheDay();
bookPreview();
