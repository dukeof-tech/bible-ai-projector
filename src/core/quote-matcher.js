// Recognises verses the preacher reads or quotes without saying the reference,
// and powers keyword search in the operator console.
//
// Every verse is indexed by its word pairs (bigrams) after folding archaic and
// modern forms together. A spoken phrase matches a verse when a run of several
// consecutive word pairs from the speech all occur in that verse; rare pairs
// ("only begotten") count for much more than common ones ("of the").
const { matchWords } = require('./text');

const MAX_DF = 1500; // ignore pairs that occur in more verses than this (too common to help)

class QuoteMatcher {
  /** @param {import('./bible').Bible} bible */
  constructor(bible) {
    this.bible = bible;
    this.N = bible.verses.length;
    this.verseWords = new Array(this.N);
    this.bigramIndex = new Map(); // "w1 w2" -> Int32Array/array of verse ids
    this.wordIndex = new Map(); // "w" -> array of verse ids
    bible.verses.forEach((v, id) => {
      const words = matchWords(v.text);
      this.verseWords[id] = words;
      const seenB = new Set();
      const seenW = new Set();
      for (let k = 0; k < words.length; k++) {
        if (!seenW.has(words[k])) {
          seenW.add(words[k]);
          push(this.wordIndex, words[k], id);
        }
        if (k + 1 < words.length) {
          const b = words[k] + ' ' + words[k + 1];
          if (!seenB.has(b)) {
            seenB.add(b);
            push(this.bigramIndex, b, id);
          }
        }
      }
    });
  }

  idfBigram(b) {
    const list = this.bigramIndex.get(b);
    return list ? Math.log(this.N / list.length) : 0;
  }

  /**
   * Find the verse being quoted in a stretch of transcript.
   * @param {string} transcript recent speech (last ~40 words is plenty)
   * @param {{near?: {book:number, chapter:number, verse:number}}} [ctx]
   *   the verse currently on screen; following verses need less evidence,
   *   so continuous reading is tracked.
   * @returns {{book, chapter, verse, score, run, confidence} | null}
   */
  detect(transcript, ctx = {}) {
    const words = matchWords(transcript).slice(-60);
    if (words.length < 2) return null;
    const pairs = [];
    for (let k = 0; k + 1 < words.length; k++) pairs.push(words[k] + ' ' + words[k + 1]);

    // Candidate verses: anything sharing a reasonably rare pair.
    const cand = new Map(); // id -> weight
    for (const b of new Set(pairs)) {
      const list = this.bigramIndex.get(b);
      if (!list || list.length > MAX_DF) continue;
      const w = Math.log(this.N / list.length);
      for (const id of list) cand.set(id, (cand.get(id) || 0) + w);
    }
    if (!cand.size) return null;

    const near = ctx.near;
    const nearId = near ? this.bible.verseId(near.book, near.chapter, near.verseEnd || near.verse) : -1;
    const nearFirst = near ? this.bible.verseId(near.book, near.chapter, near.verse) : -1;
    const onScreen = (id) => nearId >= 0 && id >= nearFirst && id <= nearId;
    const top = [...cand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
    const scored = top.map(([id]) => ({ id, ...this._runScore(pairs, id) }));
    scored.sort((a, b) => b.runWeight - a.runWeight || b.run - a.run);
    const onScreenHits = scored.filter((s) => onScreen(s.id));
    const onScreenBest = Math.max(0, ...onScreenHits.map((s) => s.runWeight));
    const onScreenEnd = Math.max(-1, ...onScreenHits.map((s) => s.endPos));

    for (const s of scored) {
      if (onScreen(s.id)) continue; // the verse already showing is not news
      // The speech fits what is already on screen about as well: stay put.
      // Unless the following verse is read *after* it: then the reading has moved on.
      const movedOn = nearId >= 0 && s.id > nearId && s.id - nearId <= 3 && s.endPos > onScreenEnd && s.run >= 3;
      if (onScreenBest >= s.runWeight * 0.9 && !movedOn) return null;
      const v = this.bible.verses[s.id];
      const verseLen = this.verseWords[s.id].length;
      const following = nearId >= 0 && s.id > nearId && s.id - nearId <= 3;
      const coverage = s.run / Math.max(1, verseLen - 1);
      const strong = s.run >= 4 && s.runWeight >= 26; // a distinctive phrase
      const long = s.run >= 5 && s.runWeight >= 23.5; // a long, fairly distinctive stretch
      const famous = s.run >= 4 && s.runWeight >= 18 && coverage >= 0.45; // half a verse, e.g. "the Lord is my shepherd"
      const shortExact = verseLen <= 4 && s.run >= verseLen - 1 && s.runWeight >= 10; // "Jesus wept."
      const followOn = following && s.run >= 3 && s.runWeight >= 12; // reading on through a passage
      if (!(strong || long || famous || shortExact || followOn)) continue;

      // Make sure it is not a near-tie with a different verse (parallel passages).
      const rival = scored.find(
        (o) => o.id !== s.id && this.bible.verses[o.id].text !== v.text && o.runWeight >= s.runWeight * 0.9
      );
      if (rival && !following) return null;
      return {
        book: v.book,
        chapter: v.chapter,
        verse: v.verse,
        score: s.runWeight,
        run: s.run,
        confidence: Math.min(1, s.runWeight / 30),
      };
    }
    return null;
  }

  // Longest stretch of consecutive spoken pairs that all appear in the verse.
  _runScore(pairs, id) {
    const words = this.verseWords[id];
    const set = new Set();
    for (let k = 0; k + 1 < words.length; k++) set.add(words[k] + ' ' + words[k + 1]);
    let best = 0;
    let bestW = 0;
    let endPos = -1;
    let run = 0;
    let runW = 0;
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      if (set.has(p)) {
        run++;
        runW += this.idfBigram(p);
        if (runW > bestW) {
          bestW = runW;
          best = run;
          endPos = i;
        }
      } else {
        run = 0;
        runW = 0;
      }
    }
    return { run: best, runWeight: bestW, endPos };
  }

  /**
   * Keyword / phrase search for the operator's search box.
   * @returns {Array<{book, chapter, verse, text, score}>}
   */
  search(query, limit = 25) {
    const words = matchWords(query);
    if (!words.length) return [];
    const scores = new Map();
    for (const w of new Set(words)) {
      const list = this.wordIndex.get(w);
      if (!list) continue;
      const idf = Math.log(this.N / list.length);
      for (const id of list) scores.set(id, (scores.get(id) || 0) + idf);
    }
    for (let k = 0; k + 1 < words.length; k++) {
      const b = words[k] + ' ' + words[k + 1];
      const list = this.bigramIndex.get(b);
      if (!list) continue;
      const bonus = Math.log(this.N / list.length);
      for (const id of list) if (scores.has(id)) scores.set(id, scores.get(id) + bonus);
    }
    const unique = new Set(words).size;
    return [...scores.entries()]
      .map(([id, score]) => {
        const vw = new Set(this.verseWords[id]);
        const covered = [...new Set(words)].filter((w) => vw.has(w)).length;
        return { id, score: score * (covered / unique) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ id, score }) => ({ ...this.bible.verses[id], score }));
  }
}

function push(map, key, id) {
  const list = map.get(key);
  if (list) list.push(id);
  else map.set(key, [id]);
}

module.exports = { QuoteMatcher };
