document.addEventListener("DOMContentLoaded", () => {
  const apiKeyWarning = document.getElementById("api-key-warning");
  const loader = document.getElementById("loader");
  const examForm = document.getElementById("exam-form");
  const questionsContainer = document.getElementById("questions-container");
  const submitBtn = document.getElementById("submit-exam-btn");
  const resultsPanel = document.getElementById("results-panel");

  const resultTitle = document.getElementById("result-title");
  const resultScore = document.getElementById("result-score");
  const resultDesc = document.getElementById("result-desc");
  const continueBtn = document.getElementById("continue-btn");
  const retryBtn = document.getElementById("retry-btn");

  const fetcher = window.apiFetch || ((p, o) => fetch(p, { credentials: "include", ...(o || {}) }));
  let currentQuestions = [];

  async function initTest() {
    if (apiKeyWarning) apiKeyWarning.style.display = "none";
    if (loader) loader.style.display = "block";

    try {
      const res = await fetcher("/api/guider-test/questions", { method: "POST" });
      if (res.status === 429) {
        if (loader) loader.style.display = "none";
        const container = document.querySelector(".test-container");
        if (container) {
          container.innerHTML = `
            <div style="text-align:center;padding:3rem;">
              <h1 style="color:#EF4444;font-family:var(--font-display);">Attempt Limit Reached</h1>
              <p style="font-size:1.2rem;color:var(--muted);margin-top:1rem;">
                You have used all 3 attempts for this month. Please try again after 30 days.
              </p>
            </div>
          `;
        }
        return;
      }

      if (!res.ok) {
        throw new Error("Could not load certification exam.");
      }

      const data = await res.json();
      renderQuestions(data.questions || []);
    } catch (error) {
      console.error("Failed to load test:", error);
      if (loader) loader.style.display = "none";
      if (apiKeyWarning) {
        apiKeyWarning.textContent = "Unable to load certification exam. Please sign in and retry.";
        apiKeyWarning.style.display = "block";
      }
    }
  }

  function renderQuestions(questions) {
    if (loader) loader.style.display = "none";
    if (examForm) examForm.style.display = "block";
    currentQuestions = questions;
    questionsContainer.innerHTML = "";

    questions.forEach((q, index) => {
      const wrap = document.createElement("div");
      wrap.className = "question-card fade-in";
      wrap.style.animationDelay = `${index * 0.1}s`;

      const title = document.createElement("div");
      title.className = "question-title";
      title.textContent = `Question ${index + 1}: ${q.question}`;
      wrap.appendChild(title);

      const grid = document.createElement("div");
      grid.className = "options-grid";
      (q.options || []).forEach((opt, optIdx) => {
        const label = document.createElement("label");
        label.className = "option-label";
        const input = document.createElement("input");
        input.type = "radio";
        input.name = `q${q.id}`;
        input.value = String(optIdx);
        input.required = true;
        const span = document.createElement("span");
        span.textContent = opt;
        label.appendChild(input);
        label.appendChild(span);
        grid.appendChild(label);
      });

      wrap.appendChild(grid);
      questionsContainer.appendChild(wrap);
    });
  }

  if (examForm) {
    examForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerText = "Scoring Exam...";
      }

      const answers = {};
      currentQuestions.forEach((q) => {
        const selected = document.querySelector(`input[name="q${q.id}"]:checked`);
        if (selected) answers[String(q.id)] = parseInt(selected.value, 10);
      });

      try {
        const res = await fetcher("/api/guider-test/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Grading failed.");

        examForm.style.display = "none";
        resultsPanel.style.display = "block";

        if (data.passed) {
          resultTitle.innerText = "Congratulations!";
          resultTitle.style.color = "var(--primary)";
          resultScore.innerText = `You scored ${data.percentage}% (Passed)`;
          resultScore.style.color = "var(--primary)";
          resultDesc.innerText = "You have passed the Agricultural Science Certification Test.";
          if (continueBtn) continueBtn.style.display = "block";
        } else {
          resultTitle.innerText = "Certification Failed";
          resultTitle.style.color = "#EF4444";
          resultScore.innerText = `You scored ${data.percentage}% (Need ${data.passingScore}% to pass)`;
          resultScore.style.color = "#EF4444";
          resultDesc.innerText = "Please review agricultural best practices and try again.";
          if (retryBtn) retryBtn.style.display = "block";
        }
      } catch (err) {
        console.error("Exam submission failed:", err);
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerText = "Submit Exam";
        }
      }
    });
  }

  if (continueBtn) {
    continueBtn.addEventListener("click", () => {
      window.location.href = "/guider.html";
    });
  }

  initTest();
});
