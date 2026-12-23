(() => {
  "use strict";

  const config = window.HSOIL_SUPABASE_CONFIG;
  const loginView = document.getElementById("loginView");
  const recoveryView = document.getElementById("recoveryView");
  const passwordResetView = document.getElementById("passwordResetView");
  const dashboardView = document.getElementById("dashboardView");
  const loginForm = document.getElementById("loginForm");
  const loginButton = document.getElementById("loginButton");
  const loginStatus = document.getElementById("loginStatus");
  const dashboardStatus = document.getElementById("dashboardStatus");
  const signOutButton = document.getElementById("signOut");
  const serviceForm = document.getElementById("serviceForm");
  const serviceStatus = document.getElementById("serviceStatus");
  const serviceRows = document.getElementById("serviceRows");
  const ratingRows = document.getElementById("ratingRows");
  const pageSize = 30;
  let ratingOffset = 0;
  let services = [];
  let session = readSession();

  function readSession() {
    try { return JSON.parse(sessionStorage.getItem("hsoil-admin-session") || "null"); }
    catch { return null; }
  }

  function saveSession(value) {
    session = value;
    if (value) sessionStorage.setItem("hsoil-admin-session", JSON.stringify(value));
    else sessionStorage.removeItem("hsoil-admin-session");
  }

  function authUrl(path) {
    return `${config.url}/auth/v1/${path}`;
  }

  async function refreshSession() {
    if (!session?.refresh_token) throw new Error("Session expired");
    const response = await fetch(authUrl("token?grant_type=refresh_token"), {
      method: "POST",
      headers: { apikey: config.publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      saveSession(null);
      throw new Error("Session expired");
    }
    saveSession({ ...data, expires_at: Date.now() + Number(data.expires_in || 3600) * 1000 });
  }

  async function adminRequest(action, values = {}, retried = false) {
    if (!config?.url || !config?.publishableKey || !config?.adminApiUrl) throw new Error("Supabase admin is not configured");
    if (!session?.access_token) throw new Error("Please sign in");
    if (Number(session.expires_at || 0) < Date.now() + 30000) await refreshSession();
    const response = await fetch(config.adminApiUrl, {
      method: "POST",
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...values }),
    });
    if (response.status === 401 && !retried) {
      await refreshSession();
      return adminRequest(action, values, true);
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || "Admin request failed");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function setStatus(element, text, kind = "") {
    element.textContent = text;
    element.className = `status${kind ? ` ${kind}` : ""}`;
  }

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function cell(row, text, className = "") {
    const item = element("td", className, text);
    row.append(item);
    return item;
  }

  function showLogin(message = "") {
    loginView.hidden = false;
    recoveryView.hidden = true;
    passwordResetView.hidden = true;
    dashboardView.hidden = true;
    signOutButton.hidden = true;
    if (message) setStatus(loginStatus, message, "error");
  }

  function showRecovery() {
    loginView.hidden = true;
    recoveryView.hidden = false;
    passwordResetView.hidden = true;
    dashboardView.hidden = true;
    signOutButton.hidden = true;
    setStatus(recoveryStatus, "");
  }

  function showPasswordReset(message = "") {
    loginView.hidden = true;
    recoveryView.hidden = true;
    passwordResetView.hidden = false;
    dashboardView.hidden = true;
    signOutButton.hidden = true;
    if (message) setStatus(passwordResetStatus, message, "error");
  }

  async function showDashboard() {
    loginView.hidden = true;
    dashboardView.hidden = false;
    signOutButton.hidden = false;
    setStatus(loginStatus, "");
    setStatus(dashboardStatus, "Բեռնվում է…");
    try {
      await loadSummary();
      ratingOffset = 0;
      await loadRatings();
      setStatus(dashboardStatus, "Տվյալները թարմացված են։", "success");
    } catch (error) {
      saveSession(null);
      showLogin(error.status === 403 ? "Այս Supabase հաշիվը չունի HS OIL ադմինիստրատորի իրավունք։" : "Մուտքը չհաջողվեց հաստատել։ Ստուգիր ադմինիստրատորի կարգավորումը և նորից փորձիր։");
    }
  }

  async function loadSummary() {
    const data = await adminRequest("summary");
    services = data.service_stats || [];
    document.getElementById("totalRatings").textContent = String(data.total_count ?? 0);
    document.getElementById("overallAverage").textContent = data.average_rating == null ? "—" : `${Number(data.average_rating).toFixed(2)} / 5`;
    document.getElementById("activeServices").textContent = String(services.filter((service) => service.is_active).length);
    renderServices();
  }

  function renderServices() {
    serviceRows.replaceChildren();
    document.getElementById("serviceEmpty").hidden = services.length > 0;
    for (const service of services) {
      const row = document.createElement("tr");
      cell(row, service.name_hy);
      cell(row, service.average_rating == null ? "—" : `${Number(service.average_rating).toFixed(2)} / 5`, "stars");
      cell(row, String(service.rating_count ?? 0));
      const state = element("span", `badge${service.is_active ? "" : " off"}`, service.is_active ? "Ակտիվ" : "Անջատված");
      const stateCell = cell(row, "");
      stateCell.append(state);
      const actions = element("div", "service-actions");
      const edit = element("button", "button secondary small", "Փոփոխել");
      edit.type = "button";
      edit.dataset.action = "edit-service";
      edit.dataset.id = service.id;
      const toggle = element("button", "button small", service.is_active ? "Անջատել" : "Ակտիվացնել");
      toggle.type = "button";
      toggle.dataset.action = "toggle-service";
      toggle.dataset.id = service.id;
      actions.append(edit, toggle);
      const actionsCell = cell(row, "");
      actionsCell.append(actions);
      serviceRows.append(row);
    }
  }

  async function loadRatings() {
    const data = await adminRequest("ratings", { offset: ratingOffset, limit: pageSize });
    ratingRows.replaceChildren();
    const rows = data.ratings || [];
    document.getElementById("ratingEmpty").hidden = Number(data.total) > 0;
    const names = new Map(services.map((service) => [service.id, service.name_hy]));
    for (const rating of rows) {
      const row = document.createElement("tr");
      cell(row, rating.created_at ? new Date(rating.created_at).toLocaleString("hy-AM") : "—", "muted");
      cell(row, rating.service_id ? (names.get(rating.service_id) || "Անհայտ ծառայություն") : "Ընդհանուր գնահատական (հին)");
      cell(row, `${"★".repeat(Number(rating.rating))}${"☆".repeat(5 - Number(rating.rating))}`, "stars");
      const remove = element("button", "button danger small", "Ջնջել");
      remove.type = "button";
      remove.dataset.action = "delete-rating";
      remove.dataset.id = String(rating.id);
      const actionCell = cell(row, "");
      actionCell.append(remove);
      ratingRows.append(row);
    }
    const from = Number(data.total) ? ratingOffset + 1 : 0;
    const to = Math.min(ratingOffset + rows.length, Number(data.total));
    document.getElementById("pageSummary").textContent = `${from}–${to} / ${Number(data.total)}`;
    document.getElementById("previousPage").disabled = ratingOffset <= 0;
    document.getElementById("nextPage").disabled = ratingOffset + rows.length >= Number(data.total);
  }

  function resetServiceForm() {
    serviceForm.reset();
    document.getElementById("serviceId").value = "";
    document.getElementById("sortOrder").value = "100";
    document.getElementById("serviceActive").checked = true;
    document.getElementById("serviceFormHeading").textContent = "Նոր ծառայություն";
    setStatus(serviceStatus, "");
  }

  function editService(service) {
    document.getElementById("serviceId").value = service.id;
    document.getElementById("nameHy").value = service.name_hy || "";
    document.getElementById("nameEn").value = service.name_en || "";
    document.getElementById("nameRu").value = service.name_ru || "";
    document.getElementById("descriptionHy").value = service.description_hy || "";
    document.getElementById("descriptionEn").value = service.description_en || "";
    document.getElementById("descriptionRu").value = service.description_ru || "";
    document.getElementById("sortOrder").value = String(service.sort_order ?? 0);
    document.getElementById("serviceActive").checked = Boolean(service.is_active);
    document.getElementById("serviceFormHeading").textContent = "Փոփոխել ծառայությունը";
    setStatus(serviceStatus, "");
    serviceForm.hidden = false;
    serviceForm.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submitService(event) {
    event.preventDefault();
    const submit = serviceForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    setStatus(serviceStatus, "Պահպանվում է…");
    try {
      const values = {
        id: document.getElementById("serviceId").value || undefined,
        name_hy: document.getElementById("nameHy").value,
        name_en: document.getElementById("nameEn").value,
        name_ru: document.getElementById("nameRu").value,
        description_hy: document.getElementById("descriptionHy").value,
        description_en: document.getElementById("descriptionEn").value,
        description_ru: document.getElementById("descriptionRu").value,
        sort_order: Number(document.getElementById("sortOrder").value),
        is_active: document.getElementById("serviceActive").checked,
      };
      await adminRequest("save-service", values);
      serviceForm.hidden = true;
      await loadSummary();
      setStatus(dashboardStatus, "Ծառայությունը պահպանվեց։", "success");
    } catch (error) {
      setStatus(serviceStatus, error.message, "error");
    } finally { submit.disabled = false; }
  }

  async function handleServiceAction(button) {
    const service = services.find((item) => item.id === button.dataset.id);
    if (!service) return;
    if (button.dataset.action === "edit-service") {
      editService(service);
      return;
    }
    if (button.dataset.action === "toggle-service") {
      button.disabled = true;
      try {
        await adminRequest("save-service", {
          id: service.id,
          slug: service.slug,
          name_hy: service.name_hy,
          name_en: service.name_en,
          name_ru: service.name_ru,
          description_hy: service.description_hy,
          description_en: service.description_en,
          description_ru: service.description_ru,
          sort_order: service.sort_order,
          is_active: !service.is_active,
        });
        await loadSummary();
        setStatus(dashboardStatus, service.is_active ? "Ծառայությունն անջատվեց։ Գնահատականների պատմությունը պահպանված է։" : "Ծառայությունն ակտիվացվեց։", "success");
      } catch (error) { setStatus(dashboardStatus, error.message, "error"); }
      finally { button.disabled = false; }
    }
  }

  async function deleteRating(button) {
    const id = button.dataset.id;
    if (!window.confirm("Ջնջե՞լ այս գնահատականը։ Գործողությունը հնարավոր չէ հետարկել։")) return;
    button.disabled = true;
    try {
      await adminRequest("delete-rating", { id });
      await loadSummary();
      if (ratingOffset > 0 && ratingOffset >= Number(document.getElementById("totalRatings").textContent)) ratingOffset = Math.max(0, ratingOffset - pageSize);
      await loadRatings();
      setStatus(dashboardStatus, "Գնահատականը ջնջվեց։", "success");
    } catch (error) { setStatus(dashboardStatus, error.message, "error"); }
    finally { button.disabled = false; }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginButton.disabled = true;
    setStatus(loginStatus, "Մուտք է կատարվում…");
    try {
      const response = await fetch(authUrl("token?grant_type=password"), {
        method: "POST",
        headers: { apikey: config.publishableKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: document.getElementById("email").value.trim(), password: document.getElementById("password").value }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.access_token || !data.refresh_token) throw new Error("Մուտքը չհաջողվեց։ Ստուգիր էլ․ փոստն ու գաղտնաբառը։");
      saveSession({ ...data, expires_at: Date.now() + Number(data.expires_in || 3600) * 1000 });
      document.getElementById("password").value = "";
      await showDashboard();
    } catch (error) { setStatus(loginStatus, error.message, "error"); }
    finally { loginButton.disabled = false; }
  });

  const recoveryForm = document.getElementById("recoveryForm");
  const recoveryButton = document.getElementById("recoveryButton");
  const recoveryStatus = document.getElementById("recoveryStatus");
  const passwordResetForm = document.getElementById("passwordResetForm");
  const passwordResetButton = document.getElementById("passwordResetButton");
  const passwordResetStatus = document.getElementById("passwordResetStatus");

  document.getElementById("forgotPassword").addEventListener("click", () => {
    document.getElementById("recoveryEmail").value = document.getElementById("email").value.trim();
    showRecovery();
  });
  document.getElementById("backToLogin").addEventListener("click", () => showLogin());

  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    recoveryButton.disabled = true;
    setStatus(recoveryStatus, "Ուղարկվում է…");
    try {
      const redirectTo = `${window.location.origin}/admin/`;
      const response = await fetch(`${authUrl("recover")}?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: "POST",
        headers: { apikey: config.publishableKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: document.getElementById("recoveryEmail").value.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.msg || data.message || "Չհաջողվեց ուղարկել հղումը։ Փորձիր մի փոքր ուշ։");
      setStatus(recoveryStatus, "Եթե այս հասցեն գրանցված է, վերականգնման հղումը կուղարկվի փոստին։ Ստուգիր նաև Spam թղթապանակը։", "success");
    } catch (error) {
      setStatus(recoveryStatus, error.message, "error");
    } finally { recoveryButton.disabled = false; }
  });

  passwordResetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("newPassword").value;
    if (password !== document.getElementById("confirmPassword").value) {
      setStatus(passwordResetStatus, "Գաղտնաբառերը չեն համընկնում։", "error");
      return;
    }
    if (!session?.access_token) {
      showLogin("Վերականգնման հղումը բացակայում է կամ ժամկետանց է։ Նոր հղում խնդրիր։");
      return;
    }
    passwordResetButton.disabled = true;
    setStatus(passwordResetStatus, "Պահպանվում է…");
    try {
      const response = await fetch(authUrl("user"), {
        method: "PUT",
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.msg || data.message || "Չհաջողվեց փոխել գաղտնաբառը։ Նոր վերականգնման հղում խնդրիր։");
      saveSession(null);
      passwordResetForm.reset();
      showLogin("Գաղտնաբառը փոխվեց։ Այժմ կարող ես մուտք գործել նոր գաղտնաբառով։");
      setStatus(loginStatus, "Գաղտնաբառը փոխվեց։ Այժմ կարող ես մուտք գործել նոր գաղտնաբառով։", "success");
      history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    } catch (error) {
      setStatus(passwordResetStatus, error.message, "error");
    } finally { passwordResetButton.disabled = false; }
  });

  function acceptRecoveryLink() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.get("type") !== "recovery") return false;
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (!accessToken) {
      showLogin("Վերականգնման հղումն անվավեր է կամ ժամկետանց։ Նոր հղում խնդրիր։");
      return true;
    }
    saveSession({ access_token: accessToken, refresh_token: refreshToken || "", expires_at: Date.now() + Number(params.get("expires_in") || 3600) * 1000 });
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    showPasswordReset();
    return true;
  }

  signOutButton.addEventListener("click", async () => {
    if (session?.access_token && config?.url) {
      try {
        await fetch(authUrl("logout"), { method: "POST", headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}` } });
      } catch { /* Clear the local session even if the network is unavailable. */ }
    }
    saveSession(null);
    showLogin("Դուրս եկար ադմինիստրատորի հաշվից։");
  });

  document.getElementById("addService").addEventListener("click", () => {
    resetServiceForm();
    serviceForm.hidden = false;
    serviceForm.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("nameHy").focus();
  });
  document.getElementById("cancelService").addEventListener("click", () => { serviceForm.hidden = true; resetServiceForm(); });
  serviceForm.addEventListener("submit", submitService);
  serviceRows.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (button) handleServiceAction(button);
  });
  ratingRows.addEventListener("click", (event) => {
    const button = event.target.closest('button[data-action="delete-rating"]');
    if (button) deleteRating(button);
  });
  document.getElementById("previousPage").addEventListener("click", async () => {
    ratingOffset = Math.max(0, ratingOffset - pageSize);
    await loadRatings().catch((error) => setStatus(dashboardStatus, error.message, "error"));
  });
  document.getElementById("nextPage").addEventListener("click", async () => {
    ratingOffset += pageSize;
    await loadRatings().catch((error) => { ratingOffset = Math.max(0, ratingOffset - pageSize); setStatus(dashboardStatus, error.message, "error"); });
  });

  if (!config?.url || !config?.publishableKey || !config?.adminApiUrl) {
    showLogin("Supabase-ի հանրային կարգավորումը բացակայում է։");
    loginButton.disabled = true;
  } else if (acceptRecoveryLink()) {
    // Recovery links authenticate briefly so the user can set a new password.
  } else if (session?.access_token) {
    showDashboard();
  }
})();

