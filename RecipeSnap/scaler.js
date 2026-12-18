/*
 * RecipeSnap – ingredient quantity parsing & scaling.
 * Handles: integers, decimals, simple fractions (1/2), mixed numbers (1 1/2),
 * unicode fractions (½, 1½), ranges (2-3, 2 to 3) and comma decimals (1,5).
 */
(function (root) {
  const UNICODE_FRACTIONS = {
    '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5',
    '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8',
    '⅞': '7/8', '⅐': '1/7', '⅑': '1/9', '⅒': '1/10'
  };
  const UF_RE = new RegExp('(\\d)?\\s*([' + Object.keys(UNICODE_FRACTIONS).join('') + '])', 'g');

  function normalise(text) {
    return String(text)
      .replace(UF_RE, (_, whole, f) => (whole ? whole + ' ' : '') + UNICODE_FRACTIONS[f])
      .replace(/(\d)\s*⁄\s*(\d)/g, '$1/$2'); // fraction slash
  }

  const NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?)';
  const LEAD_RE = new RegExp('^(\\s*)(' + NUM + ')(?:(\\s*(?:-|–|—|to|or)\\s*)(' + NUM + '))?(?![\\d/])');

  function toNumber(s) {
    s = s.trim().replace(',', '.');
    let m;
    if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + (+m[2] / +m[3] || 0);
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return +m[2] ? +m[1] / +m[2] : NaN;
    return parseFloat(s);
  }

  // Parse the leading quantity of an ingredient line.
  // Returns null when the line does not start with a number.
  function parseQuantity(text) {
    const norm = normalise(text);
    const m = norm.match(LEAD_RE);
    if (!m) return null;
    const value = toNumber(m[2]);
    if (!isFinite(value)) return null;
    const value2 = m[4] ? toNumber(m[4]) : null;
    return {
      value,
      value2: isFinite(value2) ? value2 : null,
      sep: m[3] ? m[3].trim() : '',
      rest: norm.slice(m[0].length)
    };
  }

  const NICE = [
    [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'],
    [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8']
  ];

  // Turn a number into a cook-friendly string: 1.5 -> "1 1/2", 0.333 -> "1/3"
  function formatQuantity(n) {
    if (!isFinite(n) || n <= 0) return '0';
    if (n >= 20) return String(Math.round(n));
    let whole = Math.floor(n);
    const frac = n - whole;
    if (frac < 0.04) return String(whole);
    if (frac > 0.96) return String(whole + 1);
    let best = null;
    for (const [v, label] of NICE) {
      const diff = Math.abs(frac - v);
      if (!best || diff < best.diff) best = { diff, label };
    }
    if (best.diff <= 0.04) return whole ? `${whole} ${best.label}` : best.label;
    return String(Math.round(n * 100) / 100);
  }

  // Scale an ingredient line. Returns { qty, rest, scaled } so the UI can
  // emphasise the quantity. `qty` is '' when no leading number was found.
  function scaleIngredient(text, factor) {
    const q = parseQuantity(text);
    if (!q) return { qty: '', rest: String(text), scaled: false };
    const f = isFinite(factor) && factor > 0 ? factor : 1;
    let qty = formatQuantity(q.value * f);
    if (q.value2 != null) qty += (/^[-–—]$/.test(q.sep) ? '-' : ` ${q.sep} `) + formatQuantity(q.value2 * f);
    return { qty, rest: q.rest, scaled: f !== 1 };
  }

  const api = { parseQuantity, formatQuantity, scaleIngredient, normalise };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RecipeScaler = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
