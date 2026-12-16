# English 8 · Student's Book — interactive digital edition

Interactive Digital Adaptation by ELENA CARANFIL.

## Русский

Интерактивная версия учебника английского языка для 8 класса: печатные страницы с заданиями,
которые выполняются прямо на странице, проверкой ответов, ключами, звуком к текстам и диалогам,
словарём с переводом и инструментами учителя для урока.

**Как открыть книгу.** Двойной щелчок по `site/index.html`: книга работает без сервера и без
интернета. Второй способ: `python -E -P tools/serve.py`, затем http://localhost:8080/.

**Как внести правку.** Измените файл урока в `content/lessons/` и сохраните: сайт книги обновится
сам. Пошагово — в [EDITING.md](EDITING.md).

**Что где лежит**

- `site/` — сама книга: страницы, звук, видео к разделам и программа (`site/js/`, `site/css/`);
- `content/lessons/` — данные уроков: задания, правильные ответы, объяснения, словарь;
- `content/book.json`, `content/titlepage.json`, `content/feedback.json` — оглавление, титульные
  страницы и тексты кнопки отзыва;
- `library/` — закрытый сайт для учителей: вход, каталог книг, панель администратора
  (описание в `library/README-RU.md`);
- `tools/` — вспомогательные программы: страницы из PDF учебника, маска обложки, подпись на
  страницах, форма отзывов (`tools/feedback/README-RU.md`), локальный сервер;
- `docs/answers/` — ключи ответов по каждому уроку, повторению и тесту;
- `docs/code-screens/` — фрагменты программы с пояснениями, что каждый из них делает в книге.

**Проверка**

```
node --test site/tests/
node --test library/tests/
node --test tools/feedback/
node --test tools/tests/
```

## English

An interactive edition of the grade 8 English student's book: the printed pages with exercises
done right on the page, answer checking, answer keys, audio for texts and dialogues, a glossary
with translations, and classroom tools for the teacher.

**Open the book.** Double-click `site/index.html`: it works without a server and without the
internet. Or run `python -E -P tools/serve.py` and open http://localhost:8080/.

**Edit the book.** Change a lesson file in `content/lessons/` and commit: the book's site updates
by itself. Step by step (in Russian): [EDITING.md](EDITING.md).

**What is where**

- `site/` — the book itself: pages, audio, unit videos and the program (`site/js/`, `site/css/`);
- `content/lessons/` — lesson data: exercises, correct answers, explanations, glossary;
- `content/book.json`, `content/titlepage.json`, `content/feedback.json` — contents, title pages
  and the feedback button texts;
- `library/` — the closed site for teachers: sign-in, book catalogue, administrator's panel
  (see `library/README-RU.md`);
- `tools/` — helper programs: pages from the textbook PDF, the cover mask, the credit line on
  pages, the feedback form (`tools/feedback/README-RU.md`), a local server;
- `docs/answers/` — answer keys for every lesson, review and test;
- `docs/code-screens/` — pieces of the program with notes on what each one does in the book.

**Checks**

```
node --test site/tests/
node --test library/tests/
node --test tools/feedback/
node --test tools/tests/
```
