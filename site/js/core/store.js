/* EB.store — localStorage with the "eb8:" prefix; every access is guarded (file://, private mode,
 * full quota), so nothing here ever throws.
 *   get(key, fallback) -> value       parsed JSON, or fallback
 *   set(key, value) -> boolean        false when the browser refused to save (full or blocked)
 *   remove(key) -> boolean            delete the key
 *   saveFailed()                      one toast per session: drawings and answers are not being
 *                                     saved (call it when set() returns false)
 */
(function (root) {
  "use strict";
  root.EB = root.EB || {};
  var PREFIX = "eb8:";
  var SAVE_FAILED_MSG = "Your answers and drawings can't be saved on this device (storage is full or blocked).";
  var warned = false;

  function get(key, fallback) {
    try {
      var raw = root.localStorage.getItem(PREFIX + key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function set(key, value) {
    try {
      root.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function remove(key) {
    try {
      root.localStorage.removeItem(PREFIX + key);
      return true;
    } catch (e) {
      return false;
    }
  }

  function saveFailed() {
    if (warned) return;
    warned = true;
    if (typeof document === "undefined" || !document.body) return;
    try {
      var t = document.createElement("div");
      t.className = "eb-ink-toast";
      t.setAttribute("role", "status");
      t.textContent = SAVE_FAILED_MSG;
      document.body.appendChild(t);
      root.setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 6000);
    } catch (e) { /* ignore */ }
  }

  root.EB.store = { get: get, set: set, remove: remove, saveFailed: saveFailed, SAVE_FAILED_MSG: SAVE_FAILED_MSG };
  if (typeof module !== "undefined") module.exports = root.EB.store;
})(typeof window !== "undefined" ? window : globalThis);
