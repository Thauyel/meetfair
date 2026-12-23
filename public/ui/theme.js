/* thauyel.com theme switch (optional). Load it in <head> WITHOUT defer so the page paints in the right theme:
 *   <script src="/ui/theme.js?v=2"></script>
 * Any element with data-tb-theme becomes a toggle: auto (follow the device) -> light -> dark -> auto.
 * The choice is kept in localStorage (key "tb-theme") for every thauyel.com app. Without this script the
 * kit simply follows the device. */
(function () {
  var KEY = "tb-theme", ORDER = ["auto", "light", "dark"], root = document.documentElement;
  var mem = null;   // fallback when storage is blocked (sandboxed pages)
  function read() { try { return localStorage.getItem(KEY) || mem || "auto"; } catch (e) { return mem || "auto"; } }
  function dark(t) { return t === "dark" || (t === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches); }
  function apply(t) {
    if (ORDER.indexOf(t) < 0) t = "auto";
    if (t === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      // a meta with media="(prefers-color-scheme: ...)" keeps its own colour on auto; a forced theme wins on all
      var night = t === "auto" && metas[i].media ? /dark/.test(metas[i].media) : dark(t);
      metas[i].content = night ? "#222222" : "#eeeeee";
    }
    var btns = document.querySelectorAll("[data-tb-theme]");
    for (var j = 0; j < btns.length; j++) {
      btns[j].textContent = "theme: " + t;
      btns[j].setAttribute("aria-label", "colour theme: " + t + ", change");
    }
    try { root.dispatchEvent(new CustomEvent("tb-theme", { detail: { theme: t, dark: dark(t) } })); } catch (e) {}
  }
  apply(read());
  document.addEventListener("DOMContentLoaded", function () { apply(read()); });
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("[data-tb-theme]") : null;
    if (!b) return;
    var next = ORDER[(ORDER.indexOf(read()) + 1) % ORDER.length];
    mem = next;
    try { localStorage.setItem(KEY, next); } catch (err) {}
    apply(next);
  });
  // another tab or an embedded preview changed it
  window.addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) apply(read()); });
  window.tbTheme = { get: read, set: function (t) { mem = t; try { localStorage.setItem(KEY, t); } catch (e) {} apply(t); }, isDark: function () { return dark(read()); } };
})();
