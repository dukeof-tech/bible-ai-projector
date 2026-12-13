const fs = require('fs');
const path = require('path');
const { BOOKS } = require('./books');

class Bible {
  /** @param {Array<{name:string, chapters:string[][]}>} data books in canonical order */
  constructor(data, translation = 'KJV') {
    if (!Array.isArray(data) || data.length !== 66) {
      throw new Error(`Expected 66 books, got ${data && data.length}`);
    }
    this.translation = translation;
    this.books = BOOKS.map((b, i) => ({ ...b, chapters: data[i].chapters }));
    // Flat list of verses, used by the quote matcher and for next/previous.
    this.verses = [];
    this.books.forEach((b) =>
      b.chapters.forEach((ch, ci) =>
        ch.forEach((text, vi) => {
          this.verses.push({ book: b.index, chapter: ci + 1, verse: vi + 1, text });
        })
      )
    );
    this._offsets = new Map();
    this.verses.forEach((v, id) => {
      if (v.verse === 1) this._offsets.set(`${v.book}:${v.chapter}`, id);
    });
  }

  static loadDefault() {
    const file = path.join(__dirname, '..', '..', 'data', 'kjv.json');
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    return new Bible(JSON.parse(raw), 'KJV');
  }

  chapterCount(book) {
    return this.books[book] ? this.books[book].chapters.length : 0;
  }

  verseCount(book, chapter) {
    const ch = this.books[book] && this.books[book].chapters[chapter - 1];
    return ch ? ch.length : 0;
  }

  isValid(book, chapter, verse = 1) {
    return verse >= 1 && verse <= this.verseCount(book, chapter);
  }

  /** Index into this.verses, or -1. */
  verseId(book, chapter, verse) {
    if (!this.isValid(book, chapter, verse)) return -1;
    return this._offsets.get(`${book}:${chapter}`) + verse - 1;
  }

  text(book, chapter, verse) {
    return this.isValid(book, chapter, verse) ? this.books[book].chapters[chapter - 1][verse - 1] : null;
  }

  label({ book, chapter, verse, verseEnd }) {
    const name = this.books[book].name;
    if (!verse) return `${name} ${chapter}`;
    return verseEnd && verseEnd > verse ? `${name} ${chapter}:${verse}-${verseEnd}` : `${name} ${chapter}:${verse}`;
  }

  /** Builds the slide payload sent to the projector. */
  passage({ book, chapter, verse, verseEnd }) {
    const first = verse || 1;
    const last = Math.min(Math.max(verseEnd || first, first), this.verseCount(book, chapter));
    const lines = [];
    for (let v = first; v <= last; v++) lines.push({ verse: v, text: this.text(book, chapter, v) });
    return {
      book,
      chapter,
      verse: first,
      verseEnd: last,
      reference: this.label({ book, chapter, verse: first, verseEnd: last }),
      translation: this.translation,
      lines,
    };
  }

  /** Step to the next / previous verse, crossing chapter and book boundaries. */
  step(ref, delta) {
    const anchor = delta > 0 ? ref.verseEnd || ref.verse : ref.verse;
    const id = this.verseId(ref.book, ref.chapter, anchor);
    const next = this.verses[id + delta];
    if (id < 0 || !next) return null;
    return { book: next.book, chapter: next.chapter, verse: next.verse, verseEnd: next.verse };
  }
}

module.exports = { Bible };
