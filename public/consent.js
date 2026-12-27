(function () {
  "use strict";

  var CONSENT_KEY = "pf_cookie_consent_v2";
  var GTM_ID = "GTM-5RZPJVJW";
  var gtmLoaded = false;

  function safeCurrentUrl() {
    return window.location.origin + window.location.pathname;
  }

  function sanitizeAddressBar() {
    // Marketing pages do not need query parameters. Remove them before any
    // analytics script can inspect the URL. Keep the hash for in-page links.
    if (window.location.search) {
      window.history.replaceState(window.history.state, document.title,
        window.location.pathname + window.location.hash);
    }
  }

  function loadAnalytics() {
    if (gtmLoaded) return;
    gtmLoaded = true;

    // Public marketing pages only. Never include query strings or fragments
    // in the page location/referrer values handed to Google tags.
    sanitizeAddressBar();
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("consent", "default", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      functionality_storage: "granted",
      security_storage: "granted"
    });
    window.gtag("set", "page_location", safeCurrentUrl());
    window.gtag("set", "page_referrer", document.referrer ? (new URL(document.referrer)).origin + "/" : "");

    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    var firstScript = document.getElementsByTagName("script")[0];
    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(GTM_ID);
    firstScript.parentNode.insertBefore(script, firstScript);
  }

  function readConsent() {
    try {
      var value = JSON.parse(window.localStorage.getItem(CONSENT_KEY) || "null");
      if (value && value.version === 2 && typeof value.analytics === "boolean") return value;
    } catch (_) {}
    return null;
  }

  function saveConsent(analytics, choice) {
    var value = {
      version: 2,
      necessary: true,
      analytics: !!analytics,
      advertising: false,
      choice: choice,
      updatedAt: new Date().toISOString()
    };
    try { window.localStorage.setItem(CONSENT_KEY, JSON.stringify(value)); } catch (_) {}
    if (analytics) {
      if (gtmLoaded && typeof window.gtag === "function") {
        window.gtag("consent", "update", {
          analytics_storage: "granted",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied"
        });
      } else {
        loadAnalytics();
      }
    } else if (gtmLoaded && typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        analytics_storage: "denied",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied"
      });
    }
    renderSettingsButton();
    closeBanner();
    if (!analytics && gtmLoaded) {
      // Reload into a clean no-analytics document after a visitor revokes consent.
      window.location.reload();
    }
  }

  var banner;
  var settingsButton;

  function addStyles() {
    if (document.getElementById("pf-consent-styles")) return;
    var style = document.createElement("style");
    style.id = "pf-consent-styles";
    style.textContent = [
      ".pf-consent{position:fixed;z-index:2147483000;left:14px;right:14px;bottom:14px;margin:auto;width:min(740px,calc(100% - 28px));padding:18px;border:1px solid #45454b;border-radius:16px;background:#151518;color:#f7f7f8;box-shadow:0 18px 70px #000b;font:14px/1.55 Inter,system-ui,sans-serif}",
      ".pf-consent strong{display:block;font-size:16px;margin-bottom:5px;color:#fff}",
      ".pf-consent p{margin:6px 0 13px;color:#d0d0d5}",
      ".pf-consent a{color:#ff8b86;text-decoration:underline}",
      ".pf-consent-actions{display:flex;gap:8px;flex-wrap:wrap}",
      ".pf-consent button,.pf-cookie-settings{min-height:42px;padding:9px 14px;border:1px solid #55555d;border-radius:10px;background:#222226;color:#fff;font:600 13px Inter,system-ui,sans-serif;cursor:pointer}",
      ".pf-consent button.pf-primary{background:#d93632;border-color:#d93632;color:#fff}",
      ".pf-consent-options{display:none;border-top:1px solid #444;padding-top:12px;margin-top:12px}",
      ".pf-consent-options.open{display:block}",
      ".pf-consent-options label{display:flex;align-items:center;gap:9px;margin:8px 0;color:#eee}",
      ".pf-consent-options input{width:18px;height:18px;accent-color:#d93632}",
      ".pf-cookie-settings{position:fixed;z-index:2147482000;right:14px;bottom:14px;background:#17171a;color:#eee;border-color:#555;box-shadow:0 4px 20px #0006}",
      "@media(max-width:520px){.pf-consent-actions{display:grid;grid-template-columns:1fr 1fr}.pf-consent button{width:100%}.pf-consent button.pf-primary{grid-column:1/-1}.pf-cookie-settings{right:10px;bottom:10px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function closeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function showBanner() {
    if (banner || readConsent()) return;
    addStyles();
    banner = document.createElement("section");
    banner.className = "pf-consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-modal", "false");
    banner.setAttribute("aria-label", "Cookie and analytics preferences");
    banner.innerHTML =
      '<strong>Your privacy choices</strong>' +
      '<p>PlikoFlow uses essential browser storage for security and sign-in. Optional analytics help us understand website usage and are off unless you allow them. Read our <a href="/cookie-policy.html">Cookie Policy</a> and <a href="/privacy.html">Privacy Policy</a>.</p>' +
      '<div class="pf-consent-actions">' +
      '<button type="button" data-pf-choice="reject">Reject optional</button>' +
      '<button type="button" data-pf-choice="manage">Manage choices</button>' +
      '<button type="button" class="pf-primary" data-pf-choice="accept">Accept analytics</button>' +
      '</div>' +
      '<div class="pf-consent-options">' +
      '<label><input type="checkbox" checked disabled> Essential storage (always active)</label>' +
      '<label><input type="checkbox" data-pf-analytics> Optional analytics (Google Tag Manager)</label>' +
      '<p>Advertising cookies and advertising personalization remain disabled.</p>' +
      '<button type="button" class="pf-primary" data-pf-choice="save">Save my choices</button>' +
      '</div>';
    document.body.appendChild(banner);
    banner.addEventListener("click", function (event) {
      var button = event.target.closest("[data-pf-choice]");
      if (!button) return;
      var choice = button.getAttribute("data-pf-choice");
      if (choice === "manage") {
        banner.querySelector(".pf-consent-options").classList.add("open");
        return;
      }
      if (choice === "accept") return saveConsent(true, "accepted");
      if (choice === "reject") return saveConsent(false, "rejected");
      if (choice === "save") {
        var analytics = !!banner.querySelector("[data-pf-analytics]").checked;
        return saveConsent(analytics, "custom");
      }
    });
  }

  function renderSettingsButton() {
    if (!readConsent() || settingsButton) return;
    addStyles();
    settingsButton = document.createElement("button");
    settingsButton.type = "button";
    settingsButton.className = "pf-cookie-settings";
    settingsButton.textContent = "Cookie settings";
    settingsButton.setAttribute("aria-label", "Change cookie settings");
    settingsButton.addEventListener("click", function () {
      if (gtmLoaded && typeof window.gtag === "function") {
        window.gtag("consent", "update", {
          analytics_storage: "denied",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied"
        });
      }
      settingsButton.remove();
      settingsButton = null;
      try { window.localStorage.removeItem(CONSENT_KEY); } catch (_) {}
      showBanner();
    });
    document.body.appendChild(settingsButton);
  }

  function init() {
    var consent = readConsent();
    if (consent && consent.analytics) loadAnalytics();
    if (consent) renderSettingsButton();
    else showBanner();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();