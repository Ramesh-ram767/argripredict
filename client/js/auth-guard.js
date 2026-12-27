// ===== AUTH GUARD LOGIC (Server-Verified Session) =====
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const fetcher = window.apiFetch || ((p, o) => fetch(p, { credentials: "include", ...(o || {}) }));
    const res = await fetcher("/api/auth/me");
    if (!res.ok) {
      localStorage.removeItem("agri_current_user");
      window.location.replace("/login.html");
      return;
    }

    const payload = await res.json();
    const userObj = payload.user || payload;
    if (payload.csrfToken && window.setCsrfToken) {
      window.setCsrfToken(payload.csrfToken);
    }

    // Store non-sensitive UI cache only (server session is sole authority)
    localStorage.setItem(
      "agri_current_user",
      JSON.stringify({
        id: userObj.id,
        name: `${userObj.firstName || ""} ${userObj.lastName || ""}`.trim(),
        email: userObj.email,
        role: userObj.role,
        testPassed: userObj.testPassed,
      }),
    );

    if (userObj.role !== "admin") {
      document.querySelectorAll(".admin-only").forEach((link) => {
        link.style.display = "none";
      });
    }
  } catch (e) {
    console.error("Session verification error", e);
    window.location.replace("/login.html");
  }
});
