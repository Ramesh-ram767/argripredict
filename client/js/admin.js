document.addEventListener("DOMContentLoaded", () => {
  const adminSettingsForm = document.getElementById("admin-settings-form");
  if (adminSettingsForm) {
    adminSettingsForm.innerHTML = `
      <div style="padding:1rem;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#334155;">
        <strong>Server-Managed Secrets:</strong> API keys (Gemini, OpenWeather, Data.gov.in, Twilio, GEE)
        are configured exclusively via server environment variables and cannot be viewed or edited in the browser.
      </div>
    `;
  }

  const usersTable = document.getElementById("users-table")?.querySelector("tbody");
  const predictionsTable = document.getElementById("predictions-table")?.querySelector("tbody");
  const fetcher = window.apiFetch || ((p, o) => fetch(p, { credentials: "include", ...(o || {}) }));

  async function loadAdminData() {
    if (usersTable) {
      try {
        const res = await fetcher("/api/admin/users");
        if (res.ok) {
          const users = await res.json();
          usersTable.innerHTML = "";
          users.forEach((u) => {
            const tr = document.createElement("tr");
            const dateObj = u.createdAt ? new Date(u.createdAt) : null;
            const formattedDate = dateObj ? `${dateObj.toLocaleDateString()} ${dateObj.toLocaleTimeString()}` : "—";
            tr.innerHTML = `
              <td style="font-family:monospace;color:gray;"></td>
              <td><strong></strong></td>
              <td></td>
              <td><span class="badge"></span></td>
              <td style="color:gray;font-size:0.8rem;"></td>
            `;
            const tds = tr.querySelectorAll("td");
            tds[0].textContent = `${String(u.id || "").substring(0, 8)}...`;
            tds[1].querySelector("strong").textContent = `${u.firstName || ""} ${u.lastName || ""}`.trim();
            tds[2].textContent = u.email || "";
            const badge = tds[3].querySelector(".badge");
            badge.textContent = u.role || "farmer";
            badge.classList.add(u.role === "admin" ? "admin" : u.role === "guider" ? "guider" : "farmer");
            tds[4].textContent = formattedDate;
            usersTable.appendChild(tr);
          });
        } else {
          usersTable.innerHTML = '<tr><td colspan="5" style="color:red;text-align:center;">Unauthorized or failed to load</td></tr>';
        }
      } catch (_e) {
        usersTable.innerHTML = '<tr><td colspan="5" style="color:red;text-align:center;">Network error</td></tr>';
      }
    }

    if (predictionsTable) {
      try {
        const res = await fetcher("/api/admin/predictions");
        if (res.ok) {
          const predictions = await res.json();
          predictionsTable.innerHTML = "";
          if (predictions.length === 0) {
            predictionsTable.innerHTML = '<tr><td colspan="5" style="text-align:center;opacity:0.5;">No predictions recorded yet.</td></tr>';
            return;
          }
          predictions.forEach((p) => {
            const tr = document.createElement("tr");
            tr.innerHTML = `
              <td style="font-family:monospace;color:gray;"></td>
              <td style="font-family:monospace;"></td>
              <td><strong></strong></td>
              <td style="color:var(--primary);font-weight:bold;"></td>
              <td></td>
            `;
            const tds = tr.querySelectorAll("td");
            tds[0].textContent = `${String(p.id || "").substring(0, 8)}...`;
            tds[1].textContent = p.userId ? `${String(p.userId).substring(0, 8)}...` : "Unassigned";
            tds[2].querySelector("strong").textContent = p.cropType || "Unknown";
            tds[3].textContent = `${p.predictedYield} t/ha`;
            tds[4].textContent = `${p.confidence}%`;
            predictionsTable.appendChild(tr);
          });
        } else {
          predictionsTable.innerHTML = '<tr><td colspan="5" style="color:red;text-align:center;">Unauthorized or failed to load</td></tr>';
        }
      } catch (_e) {
        predictionsTable.innerHTML = '<tr><td colspan="5" style="color:red;text-align:center;">Network error</td></tr>';
      }
    }
  }

  loadAdminData();
});
