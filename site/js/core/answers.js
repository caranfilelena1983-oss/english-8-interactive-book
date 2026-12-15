(function (root) {
  "use strict";
  root.EB = root.EB || {};

  function normalize(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[.?!,;:]+$/, "")
      .trim();
  }

  function accepts(input, accept) {
    var n = normalize(input);
    if (!n || !Array.isArray(accept)) return false;
    for (var i = 0; i < accept.length; i++) {
      if (normalize(accept[i]) === n) return true;
    }
    return false;
  }

  root.EB.answers = { normalize: normalize, accepts: accepts };
  if (typeof module !== "undefined") module.exports = root.EB.answers;
})(typeof window !== "undefined" ? window : globalThis);
