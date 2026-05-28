(() => {
  const originalFetch = window.fetch;
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  let lastLanguage = "unknown";
  const postedSubmissionIds = new Set();

  function inferLanguageFromBody(body) {
    try {
      if (!body) return "unknown";
      if (typeof body === "string") {
        const parsed = JSON.parse(body);
        return parsed.lang || parsed.language || "unknown";
      }
      if (body instanceof FormData) {
        return body.get("lang") || "unknown";
      }
      return "unknown";
    } catch {
      return "unknown";
    }
  }

  function safeJsonParse(value) {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function extractSubmissionId(data) {
    if (!data || typeof data !== "object") return null;
    return (
      data.submission_id ||
      data.submissionId ||
      data?.data?.submission_id ||
      data?.data?.submissionId ||
      data?.data?.submit?.submission_id ||
      data?.data?.submit?.submissionId ||
      null
    );
  }

  function isAcceptedPayload(data) {
    const status = (data?.status_msg || data?.statusMsg || "").toLowerCase();
    const state = (data?.state || "").toLowerCase();
    const statusCode = Number(data?.status_code ?? data?.statusCode);
    if (status === "accepted") return true;
    if (state === "success" && status.includes("accepted")) return true;
    return statusCode === 10;
  }

  function postAccepted(submissionId, language, code) {
    const key = String(submissionId || "");
    if (key && postedSubmissionIds.has(key)) return;
    if (key) {
      postedSubmissionIds.add(key);
      if (postedSubmissionIds.size > 300) {
        postedSubmissionIds.clear();
      }
    }
    window.postMessage(
      {
        source: "leetcode-bridge",
        type: "leetcode-submission-accepted",
        submissionId,
        language,
        code
      },
      "*"
    );
  }

  async function pollSubmission(submissionId, language) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const response = await originalFetch(`/submissions/detail/${submissionId}/check/`, {
        credentials: "include"
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (data.state !== "SUCCESS") continue;
      if (!isAcceptedPayload(data)) return;
      const code = data.code_answer || "";
      postAccepted(submissionId, language, code);
      return;
    }
  }

  function processResponse(url, text, languageHint) {
    const data = safeJsonParse(text);
    if (!data) return;
    const submissionId = extractSubmissionId(data);

    if (submissionId && (url.includes("/submit") || url.includes("graphql"))) {
      pollSubmission(submissionId, languageHint || lastLanguage);
      return;
    }

    if (url.includes("/submissions/detail/") && isAcceptedPayload(data)) {
      postAccepted(submissionId || "check-endpoint", languageHint || lastLanguage, data.code_answer || "");
    }
  }

  window.fetch = async function patchedFetch(input, init = {}) {
    const url = typeof input === "string" ? input : input.url;
    const response = await originalFetch(input, init);

    try {
      if (url.includes("/submit/") || url.includes("/submissions/detail/") || url.includes("/graphql")) {
        lastLanguage = inferLanguageFromBody(init?.body) || lastLanguage;
        const clone = response.clone();
        const text = await clone.text();
        processResponse(url, text, lastLanguage);
      }
    } catch {
      // ignore bridge errors
    }

    return response;
  };

  XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
    this._leetcodeUrl = typeof url === "string" ? url : "";
    return originalXhrOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function patchedSend(body) {
    try {
      const inferred = inferLanguageFromBody(body);
      if (inferred && inferred !== "unknown") {
        lastLanguage = inferred;
      }
      this.addEventListener("load", () => {
        const url = this._leetcodeUrl || "";
        if (!url.includes("/submit/") && !url.includes("/submissions/detail/") && !url.includes("/graphql")) {
          return;
        }
        processResponse(url, this.responseText, lastLanguage);
      });
    } catch {
      // ignore bridge errors
    }
    return originalXhrSend.call(this, body);
  };
})();
