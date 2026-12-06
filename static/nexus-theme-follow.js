(function() {
    var THEMES = [ "light", "dark", "soothing-blue", "warm-gold" ];
    var root = document.documentElement;
    var me = document.currentScript;
    var base;
    try {
        base = new URL(me && me.src ? me.src : location.protocol + "//" + location.hostname + "/").origin;
    } catch (e) {
        base = location.protocol + "//" + location.hostname ;
    }
    function apply(t, v) {
        if (THEMES.indexOf(t) < 0) return;
        if (root.getAttribute("data-theme") !== t) root.setAttribute("data-theme", t);
        try {
            localStorage.setItem("nexus-theme", t);
            localStorage.setItem("nexus-theme-ver", String(Number(v) || 0));
        } catch (e) {}
        try {
            window.dispatchEvent(new CustomEvent("nexus-theme", {
                detail: {
                    theme: t,
                    ver: Number(v) || 0
                }
            }));
        } catch (e) {}
    }
    window.addEventListener("message", function(e) {
        if (e.origin !== base) return;
        var d = e.data;
        if (!d || d.type !== "nexus-theme") return;
        apply(d.theme, d.ver);
    });
    function mount() {
        if (document.getElementById("nxThemeBridge")) return;
        var f = document.createElement("iframe");
        f.id = "nxThemeBridge";
        f.src = base + "/static/nexus-theme-bridge.html";
        f.title = "Nexus theme";
        f.setAttribute("aria-hidden", "true");
        f.tabIndex = -1;
        f.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden;left:-9999px;top:0";
        document.body.appendChild(f);
    }
    if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
