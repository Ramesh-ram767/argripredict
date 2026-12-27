/**
 * HarvestMind Centralized Static API Client (No React / No Vite Required)
 *
 * For Cloudflare Pages -> Render deployment, set window.HARVESTMIND_API_BASE_URL
 * to your public Render HTTPS backend URL ONLY (NEVER place secrets here!).
 * Example: window.HARVESTMIND_API_BASE_URL = "https://harvestmind-api.onrender.com";
 */
(function () {
  var isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  var defaultProdBase = "https://argripredict-1.onrender.com";

  var configuredBase =
    typeof window.HARVESTMIND_API_BASE_URL === "string"
      ? window.HARVESTMIND_API_BASE_URL.replace(/\/+$/, "")
      : "";

  window.API_BASE_URL = isLocal && !configuredBase ? "" : (configuredBase || defaultProdBase);

  // CSRF token kept strictly in memory (never in localStorage)
  var csrfToken = null;

  window.setCsrfToken = function (token) {
    if (typeof token === "string" && token.length > 0) {
      csrfToken = token;
    }
  };

  window.getCsrfToken = function () {
    return csrfToken;
  };

  window.clearCsrfToken = function () {
    csrfToken = null;
  };

  window.ensureCsrfToken = async function () {
    if (csrfToken) return csrfToken;
    var res = await fetch(window.API_BASE_URL + "/api/auth/csrf", {
      method: "GET",
      credentials: "include",
    });
    if (res.ok) {
      var data = await res.json();
      if (data && data.csrfToken) csrfToken = data.csrfToken;
    }
    return csrfToken;
  };

  var CSRF_EXEMPT = { "/api/auth/login": true, "/api/auth/register": true, "/api/messages": true };
  var PUBLIC_PAGES = { "/": true, "/index.html": true, "/login.html": true, "/marketplace.html": true };

  function getPathname(rawPath) {
    try {
      return new URL(rawPath, window.location.origin).pathname;
    } catch (_e) {
      return String(rawPath || "").split("?")[0];
    }
  }

  window.apiFetch = async function (path, options) {
    var opts = Object.assign({}, options || {});
    var skipAuthRedirect = Boolean(opts.skipAuthRedirect);
    var csrfRetried = Boolean(opts._csrfRetried);
    delete opts.skipAuthRedirect;
    delete opts._csrfRetried;

    var method = String(opts.method || "GET").toUpperCase();
    var headers = Object.assign({}, opts.headers || {});
    var reqPathname = getPathname(path);
    var isMutation = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";

    // Never transmit legacy spoofable x-user-id headers
    delete headers["x-user-id"];
    delete headers["X-User-Id"];
    delete headers["x-local-dev-user"];

    if (isMutation && !CSRF_EXEMPT[reqPathname]) {
      if (!csrfToken) {
        try {
          await window.ensureCsrfToken();
        } catch (_e) {
          // Proceed; server will enforce 403 if required
        }
      }
      if (csrfToken && !headers["X-CSRF-Token"]) {
        headers["X-CSRF-Token"] = csrfToken;
      }
    }

    opts.method = method;
    opts.headers = headers;
    opts.credentials = "include";

    var url = /^https?:\/\//i.test(path) ? path : window.API_BASE_URL + path;
    var res = await fetch(url, opts);

    // Retry once if server rejects a stale CSRF token
    if (res.status === 403 && isMutation && !CSRF_EXEMPT[reqPathname] && !csrfRetried) {
      try {
        var cloned = await res.clone().json().catch(function () { return null; });
        if (cloned && typeof cloned.error === "string" && cloned.error.toLowerCase().indexOf("csrf") !== -1) {
          csrfToken = null;
          await window.ensureCsrfToken();
          if (csrfToken) {
            var retryHeaders = Object.assign({}, headers, { "X-CSRF-Token": csrfToken });
            return window.apiFetch(path, Object.assign({}, opts, { headers: retryHeaders, _csrfRetried: true, skipAuthRedirect: skipAuthRedirect }));
          }
        }
      } catch (_e) {
        // Fall through and return original 403 response
      }
    }

    if (res.status === 401 && reqPathname !== "/api/auth/login" && reqPathname !== "/api/auth/register") {
      localStorage.removeItem("agri_current_user");
      csrfToken = null;
      var page = window.location.pathname;
      if (!skipAuthRedirect && !PUBLIC_PAGES[page]) {
        window.location.replace("/login.html");
      }
    }

    return res;
  };
})();
