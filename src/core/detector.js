// Turns a stream of transcribed speech into "show this verse" decisions.
const { parseReferences } = require('./reference-parser');
const { QuoteMatcher } = require('./quote-matcher');
const { tokenize } = require('./text');

const WINDOW_MS = 25000; // speech kept for quote matching
const CONTEXT_MS = 20 * 60 * 1000; // "verse 17" refers to the last chapter for this long
const REPEAT_MS = 20000; // do not re-trigger the same verse within this time

const keyOf = (r) => `${r.book}:${r.chapter}:${r.verse}:${r.verseEnd || r.verse}`;

class Detector {
  /** @param {import('./bible').Bible} bible */
  constructor(bible, { quoteMatcher, now = () => Date.now() } = {}) {
    this.bible = bible;
    this.matcher = quoteMatcher || new QuoteMatcher(bible);
    this.now = now;
    this.segments = []; // {text, at}
    this.current = null; // ref on screen {book, chapter, verse, verseEnd}
    this.currentAt = 0;
    this.recent = new Map(); // key -> time triggered
    this.detectQuotes = true;
  }

  /** Called when the operator changes the screen by hand, so voice context follows. */
  setCurrent(ref) {
    this.current = ref ? { ...ref } : null;
    this.currentAt = this.now();
    if (ref) this.recent.set(keyOf(ref), this.now());
  }

  reset() {
    this.segments = [];
    this.recent.clear();
  }

  /**
   * Feed one finished piece of transcript.
   * @returns the last verse decision for this piece, or null.
   */
  push(text) {
    const all = this.pushAll(text);
    return all.length ? all[all.length - 1] : null;
  }

  /**
   * Feed one finished piece of transcript and get every verse change it implies,
   * in spoken order: "Romans 8:28 ... the Lord is my shepherd ... next verse"
   * gives Romans 8:28, Psalms 23:1, Psalms 23:2.
   * @returns {Array<{ref, source:'reference'|'relative'|'quote'|'next'|'previous', label:string, heard:string, confidence:number}>}
   */
  pushAll(text) {
    const at = this.now();
    const clean = String(text || '').trim();
    if (!clean) return [];
    const prev = this.segments.length ? this.segments[this.segments.length - 1].text : '';
    this.segments.push({ text: clean, at });
    this.segments = this.segments.filter((s) => at - s.at <= WINDOW_MS).slice(-8);

    // Join with the end of the previous piece so "John chapter 3 | verse 16" still works,
    // but only act on references that reach into the new piece.
    const tail = prev.split(/\s+/).slice(-10).join(' ');
    const tailTokens = tail ? tokenize(tail).length : 0;
    const before = new Set(parseReferences(tail, this.bible).map(refKey));
    const combined = tail ? `${tail} ${clean}` : clean;
    const tokens = tokenize(combined);
    const found = parseReferences(combined, this.bible).filter((r) => r.end > tailTokens && !before.has(refKey(r)));

    const out = [];
    if (!found.length) {
      const d = this.detectQuotes ? this._fromQuote() : null;
      if (d) this._apply(d, out, clean);
      return out;
    }
    let cursor = tailTokens;
    for (const r of found) {
      if (r.index > cursor) this._quoteGap(tokens.slice(cursor, r.index), out, clean);
      const d = this._resolve(r);
      if (d) this._apply(d, out, clean);
      cursor = Math.max(cursor, r.end);
    }
    this._quoteGap(tokens.slice(cursor), out, clean);
    return out;
  }

  _apply(d, out, heard) {
    const k = keyOf(d.ref);
    if (this.current && keyOf(this.current) === k) return;
    const last = this.recent.get(k);
    if (last && this.now() - last < REPEAT_MS && d.source === 'quote') return;
    this.setCurrent(d.ref);
    out.push({ ...d, label: this.bible.label(d.ref), heard });
  }

  // A quote spoken between two references in the same piece of speech.
  _quoteGap(words, out, heard) {
    if (!this.detectQuotes || words.length < 4) return;
    const hit = this.matcher.detect(words.join(' '), { near: this.current });
    if (!hit) return;
    this._apply({ ref: { book: hit.book, chapter: hit.chapter, verse: hit.verse, verseEnd: hit.verse }, source: 'quote', confidence: hit.confidence }, out, heard);
  }

  _resolve(r) {
    const at = this.now();
    const ctxValid = this.current && at - this.currentAt <= CONTEXT_MS;
    if (r.kind === 'reference') {
      const verse = r.verse || 1;
      return {
        ref: { book: r.book, chapter: r.chapter, verse, verseEnd: r.verseEnd || verse },
        source: 'reference',
        confidence: r.explicitVerse ? 1 : 0.8,
      };
    }
    if (!ctxValid) return null;
    if (r.kind === 'relative-verse') {
      const { book, chapter } = this.current;
      if (!this.bible.isValid(book, chapter, r.verse)) return null;
      const verseEnd = r.verseEnd ? Math.min(r.verseEnd, this.bible.verseCount(book, chapter)) : r.verse;
      return { ref: { book, chapter, verse: r.verse, verseEnd }, source: 'relative', confidence: 0.9 };
    }
    if (r.kind === 'relative-chapter') {
      const { book } = this.current;
      if (!this.bible.isValid(book, r.chapter, r.verse)) return null;
      return { ref: { book, chapter: r.chapter, verse: r.verse, verseEnd: r.verseEnd || r.verse }, source: 'relative', confidence: 0.85 };
    }
    if (r.kind === 'next' || r.kind === 'previous') {
      const ref = this.bible.step(this.current, r.kind === 'next' ? 1 : -1);
      return ref ? { ref, source: r.kind, confidence: 1 } : null;
    }
    return null;
  }

  _fromQuote() {
    // Newest speech first (with a few words of the piece before, for quotes that
    // straddle a pause), then the whole recent window.
    const segs = this.segments.map((s) => s.text);
    const latest = segs[segs.length - 1];
    const prevTail = segs.length > 1 ? segs[segs.length - 2].split(/\s+/).slice(-8).join(' ') : '';
    const hit =
      this.matcher.detect(latest, { near: this.current }) ||
      (prevTail ? this.matcher.detect(`${prevTail} ${latest}`, { near: this.current }) : null) ||
      (segs.length > 2 ? this.matcher.detect(segs.slice(-3).join(' '), { near: this.current }) : null);
    if (!hit) return null;
    const ref = { book: hit.book, chapter: hit.chapter, verse: hit.verse, verseEnd: hit.verse };
    // Already showing a range that includes this verse? Leave it.
    const c = this.current;
    if (c && c.book === ref.book && c.chapter === ref.chapter && ref.verse >= c.verse && ref.verse <= (c.verseEnd || c.verse)) {
      return null;
    }
    return { ref, source: 'quote', confidence: hit.confidence };
  }
}

function refKey(r) {
  return `${r.kind}:${r.book}:${r.chapter}:${r.verse}:${r.verseEnd}`;
}

module.exports = { Detector };
