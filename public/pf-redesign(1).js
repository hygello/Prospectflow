/* ClickorFlow redesign layer: black / white / red liquid glass.
   Visual only. No app logic, data or handlers are changed.
   Loaded synchronously by stage-colors.js so there is no flash of the old design.
   To switch it off, remove the loader line from stage-colors.js. */
(function () {
  if (window.__pfRedesign) return;
  window.__pfRedesign = true;

  /* theme (dark default) */
  var THEME_KEY = "pf_theme";
  function getTheme() { try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; } catch (e) { return "dark"; } }
  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "light" ? "#E8E8EB" : "#000000");
    syncThemeControls();
  }
  document.documentElement.setAttribute("data-theme", getTheme());

  var css = [
"html:root[data-theme='dark'],html:root:not([data-theme='light']){--pf-ease:cubic-bezier(.34,1.45,.45,1);--bg:#000;--sf:#111113;--sf2:#08080a;--bd:rgba(255,255,255,.07);--tx:#fff;--mu:rgba(235,235,245,.72);--ac:#FF453A;--ak:#fff;--a2:rgba(255,255,255,.1);--ok:#fff;--okb:rgba(255,255,255,.1);",
"--pf-t3:rgba(235,235,245,.42);--pf-glass:rgba(255,255,255,.07);--pf-act:rgba(255,255,255,.14);--pf-b1:#fff;--pf-b2:#ececf0;--pf-b3:#cdcdd4;--pf-bt:#000;--pf-bi:#fff;--pf-bar:rgba(26,26,28,.62);--pf-bubble:rgba(255,255,255,.16);--pf-sheet:rgba(24,24,26,.86);--pf-shadow:rgba(0,0,0,.9);--pf-ov:rgba(0,0,0,.6);color-scheme:dark}",
"html:root[data-theme='light']{--pf-ease:cubic-bezier(.34,1.45,.45,1);--bg:#E8E8EB;--sf:#F4F4F6;--sf2:#E8E8EB;--bd:rgba(40,40,60,.09);--tx:#2A2A2F;--mu:rgba(58,58,68,.74);--ac:#E5453C;--ak:#fff;--a2:rgba(90,90,110,.12);--ok:#2A2A2F;--okb:rgba(40,40,60,.07);",
"--pf-t3:rgba(58,58,68,.46);--pf-glass:rgba(255,255,255,.5);--pf-act:rgba(90,90,110,.13);--pf-b1:#6A6A70;--pf-b2:#4A4A50;--pf-b3:#34343A;--pf-bt:#F5F5F6;--pf-bi:rgba(255,255,255,.22);--pf-bar:rgba(244,244,246,.78);--pf-bubble:rgba(40,40,60,.08);--pf-sheet:rgba(242,242,244,.94);--pf-shadow:rgba(0,0,0,.12);--pf-ov:rgba(20,20,30,.28);color-scheme:light}",

/* base */
"html body{background:var(--bg)!important;background-image:none!important;color:var(--tx);font-family:Inter,-apple-system,'SF Pro Text',system-ui,sans-serif;-webkit-font-smoothing:antialiased}",
"h1,h2,h3,.sg,.pf-camp-stats b,.pf-camp-metrics b,.hero h1,.big{font-family:Inter,-apple-system,'SF Pro Display',system-ui,sans-serif!important;letter-spacing:-.025em}",
"h1,.hero h1,.big{font-weight:600!important;letter-spacing:-.035em}",
".mu,.pf-mobile-card-category,.pf-mobile-field span{color:var(--mu)}",
"button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--ac)!important;outline-offset:2px}",

/* logo: Prospect red, Flow white */
".pf-logo{color:var(--ac)!important;font-weight:600;letter-spacing:-.03em}.pf-logo>span{color:var(--tx)!important}",

/* cards, panels, tiles: no outlines, soft glass */
".card,.plan,.pf-pill-card,.pf-mobile-card,.pf-lead-card,.pf-camp-stats>div,.pf-camp-sample,.pf-mobile-workspace,.ban,.mock,.pn,.sc,.pf-camp-undo,.pf-camp-error,.pf-inbox-empty{border:0!important;background:var(--pf-glass)!important;background-image:none!important;border-radius:24px;box-shadow:0 18px 28px -16px var(--pf-shadow)!important;-webkit-backdrop-filter:blur(28px) saturate(170%);backdrop-filter:blur(28px) saturate(170%)}",
".pf-camp-stats>div{border-radius:18px;box-shadow:none!important}",
".sc{box-shadow:none!important;background:transparent!important}",
".grid>.card:hover{transform:none;border:0!important}",
".card{padding:20px}",
".pf-lead-field{border-top:1px solid var(--bd)}",
".pf-dialog .pf-camp-lead-list,.pf-camp-sample{border:0!important;background:var(--pf-act)!important}",

/* inputs */
".in,select.in,textarea.in{border:0!important;background:var(--pf-glass)!important;border-radius:16px!important;min-height:50px;color:var(--tx)}",
".in::placeholder,input::placeholder,textarea::placeholder{color:var(--pf-t3)}",
".top input{border:0!important;background:var(--pf-glass)!important}",

/* buttons: glossy gel, press squish */
".btn{border:0!important;border-radius:17px!important;background:linear-gradient(180deg,var(--pf-b1) 0,var(--pf-b2) 48%,var(--pf-b3) 100%)!important;color:var(--pf-bt)!important;font-weight:600;box-shadow:inset 0 1px 0 var(--pf-bi),inset 0 -2px 4px rgba(0,0,0,.22),0 10px 16px -8px var(--pf-shadow)!important;transition:transform .35s var(--pf-ease),opacity .2s}",
".btn:active{transform:scale(.96)}",
".btn:hover{filter:none}",
".btn.g,.pf-camp-actions .btn.g,.pf-camp-card .pf-camp-preview{background:var(--pf-glass)!important;color:var(--tx)!important;box-shadow:none!important}",
".btn[disabled],.btn:disabled{opacity:.45}",
".btn.pf-hide-icon{border-radius:13px!important}.btn.pf-hide-icon:hover{color:var(--ac)!important}",
".pf-camp-delete,.btn.g.pf-camp-delete{color:var(--ac)!important}",
".pf-camp-card .pf-camp-send,.pf-pill-search{background:linear-gradient(180deg,var(--pf-b1) 0,var(--pf-b2) 48%,var(--pf-b3) 100%)!important;color:var(--pf-bt)!important;border-radius:17px!important;box-shadow:inset 0 1px 0 var(--pf-bi),inset 0 -2px 4px rgba(0,0,0,.22),0 10px 16px -8px var(--pf-shadow)!important}",
".pf-camp-error .btn,.pf-camp-undo .btn{background:var(--pf-act)!important;color:var(--tx)!important;box-shadow:none!important}",
".pf-camp-error{color:var(--ac)}.pf-camp-form-error{color:var(--ac)}",
".pf-mobile-actions>.pf-mobile-icon{background:var(--pf-glass)!important;color:var(--tx)!important;box-shadow:none!important}",

/* chips and pills */
".pf-source-pill,.pf-source-chip{border:0!important;background:var(--pf-glass)!important;color:var(--mu)!important;border-radius:99px!important}",
".pf-source-pill:has(input:checked),.pf-source-chip:has(input:checked){background:var(--tx)!important;color:var(--bg)!important;font-weight:600}",
".pf-source-pill:focus-within{outline-color:var(--ac)}",
".pf-pill-count{color:var(--mu)!important}.pf-pill-group-label{color:var(--mu)}",
".pf-stage-pill{border:0!important;background:var(--pf-act)!important;color:var(--tx)!important;border-radius:99px;gap:6px;align-items:center}",
".pf-stage-pill::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--stage-color);flex:none}",
".pf-stage-filter{border:0!important;background:var(--pf-glass)!important;color:var(--mu)!important}",
".pf-stage-filter:not(.g){background:var(--tx)!important;color:var(--bg)!important;border:0!important}",
".bd{border-radius:99px;background:var(--pf-act);color:var(--mu)}.bd.ok{background:var(--pf-act);color:var(--tx)}.bd.wn{background:var(--pf-act);color:var(--ac)}.bd.in2{background:var(--pf-act);color:var(--mu)}",
".pf-inbox-reply-pill{background:var(--pf-act)!important;border:0!important;color:var(--ac)!important}",
".pf-phone-chip,.pf-lead-phone{border:0!important;background:var(--pf-act)!important;color:var(--tx)!important}",
".pf-mobile-email,.pf-mobile-email a,.pf-lead-email{color:var(--mu)!important}",

/* plan picker: no outline, lighter fill + red dot */
".plan.on{background:var(--pf-act)!important;border:0!important;position:relative}",
".plan.on::after{content:'';position:absolute;top:14px;right:14px;width:10px;height:10px;border-radius:50%;background:var(--ac)}",
".th{border-bottom:1px solid var(--bd)!important}.th.on{background:var(--pf-act)!important}",
".bub{background:var(--pf-act)}.bub.me{background:var(--pf-act)}",

/* progress and bars */
".bar,.pf-camp-progress-track,.pb{background:var(--pf-act)!important}",
".bar i,.pf-camp-progress-track i,.pb i{background:var(--tx)!important}",
".pf-pipeline-count{color:var(--tx)!important}.pf-pipeline-name{color:var(--mu)!important}.pf-pipeline-row{border-bottom:1px solid var(--bd)!important}",

/* chart colours (series) */
"svg [stroke='#ff8a3d'],svg [stroke='#F97316']{stroke:var(--tx)!important}svg [fill='#ff8a3d'],svg [fill='#F97316']{fill:var(--tx)!important}",
"svg [stroke='#34D399'],svg [stroke='#4cc27f'],svg [stroke='#ff5e7e']{stroke:var(--ac)!important}svg [fill='#34D399'],svg [fill='#4cc27f'],svg [fill='#ff5e7e']{fill:var(--ac)!important}",
"svg [stroke='#ffd08a']{stroke:#AEAEB2!important}svg [fill='#ffd08a']{fill:#AEAEB2!important}",
"b[style*='#F97316'],b[style*='#ff8a3d']{color:var(--tx)!important}b[style*='#34D399'],b[style*='#4cc27f']{color:var(--ac)!important}",
".hm span[style*='255,138,61']{filter:grayscale(1)}",
"button[style*='#ff8a3d']{background:var(--tx)!important;color:var(--bg)!important}",
".pf-chart-wrap svg circle[tabindex]:focus{stroke:var(--tx)}",

/* tables */
"table th{border-bottom:1px solid var(--bd)!important}table td{border-color:var(--bd)}",
"@media(max-width:860px){tr{background:var(--pf-glass)!important;border:0!important;border-radius:20px!important;box-shadow:0 18px 28px -16px var(--pf-shadow)}}",

/* desktop shell */
".side{background:var(--sf2)!important;border-right:0!important}",
".nv:hover{background:var(--pf-glass)!important;color:var(--tx)}.nv.on,.nv.on:hover{background:var(--pf-act)!important;color:var(--tx)!important}",
".top,.lnav{border:0!important;background:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}",
".mbar{border:0!important;background:transparent!important}",
".av,.pf-mobile-avatar{border:0!important;background:var(--pf-glass)!important}",
".pf-mobile-label{color:var(--ac)!important}",
".pf-mobile-workspace h1{font-weight:600}",
".drawer{background:var(--bg);padding-bottom:calc(110px + env(safe-area-inset-bottom,0px))!important}.drawer .pf-theme{margin:12px 14px}.pf-drawer-privacy{border-color:var(--bd)!important}",

/* landing */
".h2s h1>span[style*='var(--ac)']{color:var(--pf-t3)!important}",
".scr .sg>span[style*='var(--ac)']{color:var(--tx)!important}",
".gt{background:none!important;color:var(--pf-t3)!important;-webkit-text-fill-color:currentColor!important}",
".marq{border-block:0}",
".mrow,.rw{border-bottom:1px solid var(--bd)}",
".chap{border-top:1px solid var(--bd)}",
".chap .n,.stp .n{color:var(--ac)}",
".cur::after{background:var(--ac)}",
".pf-landing-menu summary{width:44px;height:44px;border:0!important;border-radius:50%!important;background:var(--pf-glass)!important;color:var(--tx)}",
".pf-landing-menu-panel{border:0!important;background:var(--pf-sheet)!important;-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);border-radius:24px!important;width:200px;padding:12px;box-shadow:0 24px 40px -16px var(--pf-shadow)!important}",
".pf-landing-menu-panel .btn{min-height:48px}",

/* dialogs, toasts, message panel, cookie */
".pf-dialog,.pf-modal{border:0!important;background:var(--pf-sheet)!important;-webkit-backdrop-filter:blur(40px) saturate(180%);backdrop-filter:blur(40px) saturate(180%);border-radius:28px!important;box-shadow:0 30px 60px -20px var(--pf-shadow)!important}",
".pf-dialog-backdrop,.pf-modal-backdrop{background:var(--pf-ov)!important;-webkit-backdrop-filter:blur(8px)!important;backdrop-filter:blur(8px)!important}",
".pf-notice{border:0!important;background:var(--pf-sheet)!important;color:var(--tx)!important;border-radius:20px!important;-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);box-shadow:0 18px 30px -14px var(--pf-shadow)!important}",
".pf-message-panel{background:var(--bg)!important}.pf-message-head{border-bottom:1px solid var(--bd)!important}",
".pf-cookie-banner,.pf-cookie-launch{border:0!important;background:var(--pf-sheet)!important;-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);border-radius:24px!important;color:var(--tx)}",
".pf-cookie-banner p,.pf-cookie-settings label{color:var(--mu)!important}",
".pf-cookie-banner a{color:var(--tx)!important}",
".pf-cookie-actions button{border:0!important;background:var(--pf-glass)!important;color:var(--tx)!important;border-radius:14px!important}",
".pf-cookie-actions button.primary{background:linear-gradient(180deg,var(--pf-b1),var(--pf-b2) 48%,var(--pf-b3))!important;color:var(--pf-bt)!important}",
".pf-cookie-settings{border-top:1px solid var(--bd)!important}",
".pf-legal-footer{border-top:1px solid var(--bd)!important}",

/* floating glass tab bar with sliding bubble */
"@media(max-width:860px){html body .tabbar{display:grid!important;grid-template-columns:repeat(6,minmax(0,1fr));left:12px!important;right:12px!important;bottom:calc(12px + env(safe-area-inset-bottom,0px))!important;min-height:0!important;padding:6px!important;border:0!important;border-radius:34px!important;background:var(--pf-bar)!important;-webkit-backdrop-filter:blur(30px) saturate(180%)!important;backdrop-filter:blur(30px) saturate(180%)!important;box-shadow:0 20px 30px -14px var(--pf-shadow)!important;position:fixed!important;z-index:1050}",
"html body .tabbar button{position:relative;z-index:1;min-height:56px!important;border-radius:28px!important;color:var(--pf-t3)!important;background:transparent!important;font-size:10px!important;font-weight:600!important;letter-spacing:-.015em;padding:0!important;gap:3px;transition:color .3s}",
"html body .tabbar button span{font-size:10px!important}",
"html body .tabbar button.on{color:var(--tx)!important;background:transparent!important}",
"html body .tabbar button.on:before{display:none!important}",
".pf-bub{position:absolute;top:6px;bottom:6px;left:6px;width:calc((100% - 12px)/6);border-radius:28px;background:var(--pf-bubble);box-shadow:inset 0 -8px 12px -8px rgba(0,0,0,.3);transform:translateX(calc(var(--i,0)*100%));transition:transform .6s var(--pf-ease);z-index:0;pointer-events:none}",
".pf-cookie-banner,.pf-cookie-settings-panel{bottom:calc(92px + env(safe-area-inset-bottom,0px))!important}",
".body{padding-bottom:calc(120px + env(safe-area-inset-bottom,0px))!important}}",

/* theme control */
".pf-theme{display:flex;flex-direction:column;gap:8px;margin:12px 0}.pf-theme>span{font-size:13px;color:var(--mu);font-weight:500}",
".pf-theme>div{display:flex;padding:3px;border-radius:16px;background:var(--pf-glass)}",
".pf-theme button{flex:1;min-height:40px;border:0;border-radius:13px;background:transparent;color:var(--mu);font:inherit;font-weight:600;font-size:14px;cursor:pointer;transition:all .3s var(--pf-ease)}",
".pf-theme button.on{background:var(--pf-act);color:var(--tx)}",

/* motion polish */
"@media(prefers-reduced-motion:no-preference){#app>*{animation:pfIn .38s cubic-bezier(.2,.8,.2,1)}@keyframes pfIn{from{opacity:.0;transform:translateY(8px)}to{opacity:1;transform:none}}}",
".stat,.sg,.pf-camp-metrics b{font-variant-numeric:tabular-nums}"
  ].join("\n");

  var st = document.createElement("style");
  st.id = "pf-redesign";
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  /* JS helpers: logo colouring, sliding bubble, theme controls */
  var lastIdx = -1;
  function markLogos() {
    var n = document.querySelectorAll(".sg:not(.pf-logo)");
    for (var i = 0; i < n.length; i++) if (n[i].textContent === "ClickorFlow") n[i].classList.add("pf-logo");
  }
  function syncBubble() {
    var tb = document.querySelector(".tabbar");
    if (!tb) return;
    var btns = [].filter.call(tb.children, function (c) { return c.tagName === "BUTTON"; });
    var idx = -1;
    btns.forEach(function (b, i) { if (b.classList.contains("on")) idx = i; });
    var bub = tb.querySelector(".pf-bub");
    if (!bub) {
      bub = document.createElement("i");
      bub.className = "pf-bub";
      bub.setAttribute("aria-hidden", "true");
      tb.insertBefore(bub, tb.firstChild);
      if (lastIdx > -1 && idx > -1 && lastIdx !== idx) {
        bub.style.setProperty("--i", lastIdx);
        void bub.offsetWidth;
        requestAnimationFrame(function () { bub.style.setProperty("--i", idx); });
      } else if (idx > -1) {
        bub.style.setProperty("--i", idx);
      }
    } else if (idx > -1) {
      bub.style.setProperty("--i", idx);
    }
    bub.style.opacity = idx > -1 ? "1" : "0";
    if (idx > -1) lastIdx = idx;
  }
  function themeBlock() {
    var w = document.createElement("div");
    w.className = "pf-theme";
    w.innerHTML = '<span>Appearance</span><div role="group" aria-label="Appearance"><button type="button" data-pftheme="dark">Dark</button><button type="button" data-pftheme="light">Light</button></div>';
    return w;
  }
  function syncThemeControls() {
    var t = getTheme();
    [].forEach.call(document.querySelectorAll("[data-pftheme]"), function (b) {
      var on = b.getAttribute("data-pftheme") === t;
      if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
      var ap = on ? "true" : "false";
      if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
    });
  }
  function addThemeControls() {
    var dr = document.querySelector(".drawer");
    if (dr && !dr.querySelector(".pf-theme")) {
      var blk = themeBlock();
      var anchor = dr.querySelector(':scope > .pf-drawer-privacy') || dr.querySelector(':scope > .btn.g.f');
      if (anchor) dr.insertBefore(blk, anchor); else dr.appendChild(blk);
    }
    var sd = document.querySelector(".side");
    if (sd && !sd.querySelector(".pf-theme")) sd.appendChild(themeBlock());
    syncThemeControls();
  }
  var queued = false;
  function sync() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      markLogos();
      syncBubble();
      addThemeControls();
    });
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-pftheme]");
    if (b) { ev.preventDefault(); setTheme(b.getAttribute("data-pftheme")); }
  });
  function start() {
    var app = document.getElementById("app") || document.body;
    new MutationObserver(sync).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    sync();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
