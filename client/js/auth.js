// ===== SECURE SESSION-BASED AUTHENTICATION =====
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const loadingOverlay = document.getElementById("auth-loading");
const loginError = document.getElementById("login-error");
const registerError = document.getElementById("register-error");

function apiCall(path, options) {
  return window.apiFetch
    ? window.apiFetch(path, options)
    : fetch(path, { credentials: "include", ...(options || {}) });
}

function showLoading(show) {
  if (loadingOverlay) loadingOverlay.style.display = show ? "flex" : "none";
}

function showError(element, message) {
  if (!element) return;
  element.innerText = message;
  element.style.display = "block";
  setTimeout(() => {
    element.style.display = "none";
  }, 6000);
}

function storeSafeUiProfile(userData) {
  if (userData.csrfToken && window.setCsrfToken) {
    window.setCsrfToken(userData.csrfToken);
  }
  localStorage.setItem(
    "agri_current_user",
    JSON.stringify({
      id: userData.id,
      name: `${userData.firstName || ""} ${userData.lastName || ""}`.trim(),
      email: userData.email,
      role: userData.role,
      testPassed: userData.testPassed,
    }),
  );
}

function redirectForRole(userData) {
  if (userData.role === "admin") {
    window.location.href = "/admin.html";
  } else if (userData.role === "guider") {
    window.location.href = userData.testPassed ? "/guider.html" : "/guider-test.html";
  } else {
    window.location.href = "/dashboard.html";
  }
}

if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    showLoading(true);
    try {
      const res = await apiCall("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (res.ok) {
        const userData = await res.json();
        storeSafeUiProfile(userData);
        redirectForRole(userData);
      } else {
        const errObj = await res.json().catch(() => ({}));
        showLoading(false);
        showError(loginError, errObj.message || errObj.error || "Invalid email or password.");
      }
    } catch (_e) {
      showLoading(false);
      showError(loginError, "Could not connect to server.");
    }
  });
}

if (registerForm) {
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("reg-name").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const password = document.getElementById("reg-password").value;

    showLoading(true);
    try {
      // Never send client-controlled role — server always assigns 'farmer'
      const res = await apiCall("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });

      if (res.ok) {
        const userData = await res.json();
        storeSafeUiProfile(userData);
        redirectForRole(userData);
      } else {
        const errObj = await res.json().catch(() => ({}));
        showLoading(false);
        showError(registerError, errObj.message || errObj.error || "Registration failed.");
      }
    } catch (_e) {
      showLoading(false);
      showError(registerError, "Could not connect to server.");
    }
  });
}

window.logout = async function () {
  try {
    await apiCall("/api/auth/logout", { method: "POST" });
  } catch (_e) {
    // Continue clearing client cache even if network fails
  }
  if (window.clearCsrfToken) window.clearCsrfToken();
  localStorage.removeItem("agri_current_user");
  window.location.href = "/login.html";
};
