import {
  SelectionError,
  catalogRevisionChanged,
  defaultSelection,
  featureRequirements,
  firmwareRefLabel,
  optionReason,
  parseSelection,
  resolveSelection,
  selectableFirmwareRefs,
  selectionQuery,
} from "./selection.mjs?v=7";
import {initFleet} from "./fleet.js?v=18";
import {buildEstimate} from "./build-estimate.mjs?v=2";
import {initBuildProgress} from "./build-progress.mjs?v=1";
import {addExample, displayCatalog, exampleFor, showInstallMethod, showSummary} from "./guide.mjs?v=1";

(async () => {
  const themeStorageKey = "hds-custom-build-theme-v1";
  const themeRoot = document.documentElement;
  const themeToggle = document.querySelector("#theme-toggle");
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  const applyTheme = preference => {
    const dark = preference === "dark" || preference === "system" && systemTheme.matches;
    themeRoot.dataset.themePreference = preference;
    themeRoot.dataset.theme = dark ? "dark" : "light";
    const current = preference === "system" ? "System" : dark ? "Dark" : "Light";
    const label = `${current} theme; switch to ${dark ? "light" : "dark"} theme`;
    themeToggle.setAttribute("aria-pressed", String(dark));
    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = label;
    document.querySelector("#theme-color").content = dark ? "#111413" : "#0d6b4f";
  };
  applyTheme(themeRoot.dataset.themePreference || "system");
  themeToggle.addEventListener("click", () => {
    const preference = themeRoot.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(preference);
    try {
      localStorage.setItem(themeStorageKey, JSON.stringify({version: 1, preference}));
    } catch {
    }
  });
  systemTheme.addEventListener("change", () => {
    if (themeRoot.dataset.themePreference === "system") applyTheme("system");
  });

  const apiBase = "https://openscale-custom-builds.odevstudio.workers.dev";
  const response = await fetch("catalog.json", {cache: "no-store"});
  if (!response.ok) throw new Error(`catalog request failed: ${response.status}`);
  const catalog = displayCatalog(await response.json());
  const icons = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>'
  };
  const defaults = defaultSelection(catalog);
  const recommendation = document.querySelector("#recommended-version");
  recommendation.textContent = defaults.firmware_ref === "main" ? "waiting for a stable version" :
    firmwareRefLabel(defaults.firmware_ref);
  const installStorageKey = "hds-custom-build-install-v1";
  let installMethod = "wifi";
  try {
    const storedInstall = JSON.parse(localStorage.getItem(installStorageKey));
    if (storedInstall?.version === 1 && ["wifi", "usb"].includes(storedInstall.method)) {
      installMethod = storedInstall.method;
    }
  } catch {
  }
  const withInstallRequirements = candidate => installMethod === "wifi" ? {
    ...candidate,
    features: [...new Set([...candidate.features, "pull-ota"])],
  } : candidate;
  let invalidLink = false;
  let selected = defaults;
  if (location.search) {
    try {
      selected = parseSelection(location.search, catalog);
    } catch {
      invalidLink = true;
    }
  }
  selected = withInstallRequirements(selected);
  const refSelect = document.querySelector("#firmware-ref");
  const featureRoot = document.querySelector("#features");
  const pluginRoot = document.querySelector("#plugins");
  const featureById = new Map(catalog.features.map(item => [item.id, item]));
  const pluginById = new Map(catalog.plugins.map(item => [item.id, item]));
  const previewDialog = document.querySelector("#plugin-preview");
  const previewTitle = document.querySelector("#plugin-preview-title");
  const previewImage = document.querySelector("#plugin-preview-image");
  const previewHandbook = document.querySelector("#plugin-preview-handbook");
  const buildButton = document.querySelector("#request-build");
  const updateBuildProgress = initBuildProgress(document.querySelector("#build-progress"));
  const fleetPanel = document.querySelector("#fleet-panel");
  let toastTimer;
  let statusTimer;
  let pollTimer;
  let pollRemaining = 0;
  let selectionGeneration = 0;
  let selectionController;
  let currentSelection;
  let currentCombinationHash = "";
  let currentBuildState = "checking";
  let catalogRetryDelay = 2000;
  let lastBuildResult;
  let handbookRequest = 0;

  const escapeHtml = value => String(value).replace(/[&<>'"]/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
  const validPreviewPath = (plugin, path) => typeof path === "string" &&
    new RegExp(`^plugin-media/${plugin.id}/[0-9a-f]{64}\\.(png|jpg|jpeg|webp)$`).test(path);
  const validHandbookPath = (plugin, value) => typeof value === "string" &&
    new RegExp(`^plugin-media/${plugin.id}/[0-9a-f]{64}\\.md$`).test(value);

  const makeOption = (item, kind) => {
    const wrapper = document.createElement("div");
    const inputId = escapeHtml(`${kind}-${item.id}`);
    const nameId = `${inputId}-name`;
    const hasRecommendation = kind === "plugin" &&
      (item.recommends?.features.length || item.recommends?.plugins.length);
    wrapper.className = `option-card${hasRecommendation ? " has-recommendation" : ""}`;
    wrapper.dataset.id = item.id;
    wrapper.innerHTML = `
      <input class="native-check" id="${inputId}" type="checkbox" aria-labelledby="${nameId}" aria-describedby="${inputId}-description ${inputId}-reason" data-kind="${kind}" value="${escapeHtml(item.id)}">
      <label class="check-target" for="${inputId}">
        <span class="check-box" aria-hidden="true">${icons.check}</span>
        <span class="option-copy">
          <span class="option-name" id="${nameId}">${escapeHtml(item.name)}</span>
          <span class="option-description" id="${inputId}-description">${escapeHtml(item.description || "")}</span>
          <span class="status-badge" id="${inputId}-reason"></span>
        </span>
      </label>
      <details class="technical"><summary>Details</summary>
        <strong>${escapeHtml(item.technicalName)}</strong>
        <p>${escapeHtml(item.tooltip || item.description)}</p>
      </details>`;
    addExample(wrapper, item);
    if (kind === "plugin") {
      const actions = document.createElement("div");
      actions.className = "plugin-actions";
      if (hasRecommendation) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "recommend-button";
        button.dataset.recommendPlugin = item.id;
        button.textContent = "Use suggested setup";
        actions.append(button);
      }
      if (validHandbookPath(item, item.presentation?.handbook)) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "handbook-link";
        button.dataset.handbookPlugin = item.id;
        button.textContent = "Read guide";
        actions.append(button);
      }
      if (validPreviewPath(item, item.presentation?.image)) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "preview-button";
        button.dataset.previewPlugin = item.id;
        button.textContent = "Preview";
        actions.append(button);
      }
      if (actions.childElementCount) wrapper.append(actions);
    }
    return wrapper;
  };

  selectableFirmwareRefs(catalog).forEach(ref => refSelect.add(new Option(firmwareRefLabel(ref), ref)));
  catalog.plugins.forEach(item => pluginRoot.append(makeOption(item, "plugin")));
  catalog.features.filter(item => !item.hidden).forEach(item => {
    const root = item.id === "energy-menu" ? pluginRoot : featureRoot;
    root.append(makeOption(item, "feature"));
  });

  const requirementReason = (featureId, resolved) => {
    const reasons = [];
    resolved.plugins.forEach(id => {
      const plugin = pluginById.get(id);
      if (plugin?.requires.includes(featureId)) reasons.push(plugin.name);
    });
    resolved.features.forEach(id => {
      if (id === featureId) return;
      const feature = featureById.get(id);
      if (feature && featureRequirements(feature, resolved.firmware_ref).includes(featureId)) reasons.push(feature.name);
    });
    const unique = [...new Set(reasons)];
    return unique.length ? `Needed for ${unique.join(", ")}. Turn off ${unique.length > 1 ? "those options" : "that option"} first.` : "Included for your other choices";
  };

  const pluginRequirementReason = (pluginId, resolved) => {
    const reasons = resolved.plugins
      .map(id => pluginById.get(id))
      .filter(plugin => plugin?.depends_on.includes(pluginId))
      .map(plugin => plugin.name);
    return reasons.length ? `Needed for ${reasons.join(", ")}` : "Included for your other choices";
  };

  const showToast = message => {
    const toast = document.querySelector("#toast");
    document.querySelector("#toast-message").textContent = message;
    clearTimeout(toastTimer);
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
  };

  const setStatus = (result, generation = selectionGeneration) => {
    if (generation !== selectionGeneration) return;
    const buildState = document.querySelector("#build-state");
    const combinationHash = result.combination_hash || "";
    const failureMessages = {
      dispatch_failed: "We could not start preparing your software.",
      build_failed: "We could not prepare your software.",
      build_timeout: "Preparing your software took too long."
    };
    const messages = {
      missing: "Prepare your software now. You can install it later.",
      expired: "This test version has expired. Reload the page for the latest version.",
      queued: "",
      building: "Preparing your software.",
      ready: installMethod === "wifi" ? "Your software is ready. Continue to My scales to choose where to install it." :
        "Download the ZIP file, then open it in HDS Updater on your computer.",
      failed: failureMessages[result.failure_code] || "We could not finish preparing your software.",
      unavailable: ["builder_ref_unavailable", "firmware_ref_unavailable"].includes(result.errorCode)
        ? "We could not find this software version. Try another version."
        : "We could not check your software. Check your connection and try again.",
      updating: "Updating the list of available options.",
      "rate-limited": "Weekly limit reached. You can still use software that is already prepared.",
      checking: "Checking whether your software is ready."
    };
    const labels = {missing: "Not started", queued: "Waiting", building: "Preparing",
      failed: "Failed", "rate-limited": "Weekly limit", updating: "Updating"};
    buildState.className = `ready state-${result.connectionLost ? "unavailable" : result.state}`;
    buildState.textContent = result.connectionLost || result.retryDelay ? "Reconnecting"
      : labels[result.state] || result.state[0].toUpperCase() + result.state.slice(1);
    currentCombinationHash = combinationHash;
    currentBuildState = result.state;
    lastBuildResult = result;
    updateBuildProgress({...result, pollingPaused: pollRemaining <= 0});
    const updaterLink = document.querySelector("#hds-updater-link");
    const updaterReady = result.state === "ready" && installMethod === "usb";
    updaterLink.classList.toggle("is-ready", updaterReady);
    updaterLink.setAttribute(
      "aria-label", updaterReady ? "Open HDS Updater for this build" : "Open HDS Updater",
    );
    const retryMessage = result.retryDelay ? `Checking again in ${result.retryDelay / 1000} seconds.`
      : result.state === "failed" ? (result.retryable ? " One retry is available." : " No retries remain.") : "";
    document.querySelector("#status-message").textContent =
      result.connectionLost ? "Connection lost. Showing the last known progress."
        : [messages[result.state] ?? messages.unavailable, retryMessage, buildEstimate(result, currentSelection)].filter(Boolean).join(" ");
    buildButton.textContent = result.state === "unavailable" ? "Check again" :
      result.state === "failed" ? "Try again" : "Prepare my software";
    buildButton.hidden = result.state === "ready" || result.state === "failed" && !result.retryable;
    document.querySelector("#open-updater").hidden = !updaterReady;
    buildButton.disabled = Boolean(result.retryDelay) ||
      (!["missing", "unavailable"].includes(result.state) && !(result.state === "failed" && result.retryable));
    const downloads = document.querySelector("#downloads");
    downloads.replaceChildren();
    const wifiDownload = document.querySelector("#wifi-download");
    wifiDownload.replaceChildren();
    if (result.state === "ready") {
      Object.entries(result.downloads || {}).forEach(([name, href]) => {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = name === "HDS_FW_custom.zip" ? "Download ZIP" : name;
        (updaterReady ? downloads : wifiDownload).append(link);
      });
    }
    if (["queued", "building"].includes(result.state) && combinationHash) {
      schedulePoll(combinationHash, generation);
    }
    document.dispatchEvent(new CustomEvent("openscale-build-status", {
      detail: {state: result.state, combinationHash},
    }));
  };

  const apiRequest = async (path, options = {}) => {
    const apiResponse = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: {"Content-Type": "application/json", ...(options.headers || {})}
    });
    const result = await apiResponse.json();
    if (!apiResponse.ok) {
      const error = new Error(result.error || `request failed: ${apiResponse.status}`);
      error.result = result;
      error.status = apiResponse.status;
      throw error;
    }
    return result;
  };

  const clearCatalogReload = () => {
    catalogRetryDelay = 2000;
    try {
      sessionStorage.removeItem("hds-custom-build-catalog-reload");
    } catch {
    }
  };

  const handleCatalogStale = (error, generation, selection) => {
    if (error.result?.error !== "catalog_stale") return false;
    setStatus({state: "updating"}, generation);
    try {
      if (!sessionStorage.getItem("hds-custom-build-catalog-reload")) {
        sessionStorage.setItem("hds-custom-build-catalog-reload", "1");
        location.reload();
        return true;
      }
    } catch {
    }
    const retryDelay = catalogRetryDelay;
    catalogRetryDelay = Math.min(catalogRetryDelay * 2, 30000);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(async () => {
      if (generation !== selectionGeneration) return;
      let revisionChanged = false;
      try {
        revisionChanged = await catalogRevisionChanged(fetch, catalog.catalog_revision);
      } catch {
      }
      if (generation !== selectionGeneration) return;
      if (revisionChanged) {
        location.reload();
        return;
      }
      await checkStatus(selection, generation);
    }, retryDelay);
    return true;
  };

  const schedulePoll = (combinationHash, generation) => {
    clearTimeout(pollTimer);
    if (pollRemaining <= 0 || generation !== selectionGeneration) return;
    pollTimer = setTimeout(async () => {
      try {
        pollRemaining -= 1;
        const result = await apiRequest(`/api/v1/status/${combinationHash}`, {
          signal: selectionController.signal
        });
        if (result.combination_hash === combinationHash) setStatus(result, generation);
      } catch (error) {
        if (error.name !== "AbortError") {
          setStatus({...lastBuildResult, connectionLost: true, combination_hash: combinationHash}, generation);
        }
      }
    }, 10000);
  };

  const checkStatus = async (selection, generation, attempt = 0) => {
    if (generation !== selectionGeneration) return;
    clearTimeout(statusTimer);
    clearTimeout(pollTimer);
    pollRemaining = 300;
    setStatus({state: "checking"}, generation);
    try {
      const result = await apiRequest("/api/v1/status", {
        method: "POST",
        body: JSON.stringify(selection),
        signal: selectionController.signal
      });
      if (generation !== selectionGeneration) return;
      clearCatalogReload();
      setStatus(result, generation);
    } catch (error) {
      if (error.name === "AbortError" || generation !== selectionGeneration) return;
      if (handleCatalogStale(error, generation, selection)) return;
      const retryable = !error.status || error.status === 408 || error.status >= 500;
      const retryDelay = retryable && attempt < 5 ? Math.min(2000 * 2 ** attempt, 30000) : 0;
      setStatus({state: "unavailable", errorCode: error.result?.error, retryDelay}, generation);
      if (retryDelay) {
        statusTimer = setTimeout(() => checkStatus(selection, generation, attempt + 1), retryDelay);
      }
    }
  };

  const recommendationAvailable = plugin => {
    try {
      resolveSelection(catalog, {
        firmware_ref: selected.firmware_ref,
        features: plugin.recommends.features,
        plugins: [plugin.id, ...plugin.recommends.plugins]
      });
      return true;
    } catch {
      return false;
    }
  };

  const render = () => {
    const resolved = resolveSelection(catalog, selected);
    refSelect.value = selected.firmware_ref;
    document.querySelectorAll('[data-kind="feature"]').forEach(input => {
      const id = input.value;
      const card = input.closest(".option-card");
      const isRequested = selected.features.includes(id);
      const isResolved = resolved.features.includes(id);
      const installRequired = id === "pull-ota" && installMethod === "wifi";
      const isRequired = installRequired || isResolved && !isRequested;
      const unavailableReason = isResolved ? "" : optionReason(catalog, selected, "feature", id);
      input.checked = isResolved;
      input.disabled = isRequired || Boolean(unavailableReason);
      card.classList.toggle("is-checked", isResolved);
      card.classList.toggle("is-required", isRequired);
      card.classList.toggle("is-disabled", input.disabled);
      card.classList.toggle("is-unavailable", Boolean(unavailableReason));
      card.querySelector(".status-badge").textContent = installRequired ?
        "Needed to install over WiFi" : isRequired ? requirementReason(id, resolved) : unavailableReason;
    });
    document.querySelectorAll('[data-kind="plugin"]').forEach(input => {
      const plugin = pluginById.get(input.value);
      const card = input.closest(".option-card");
      const isRequested = selected.plugins.includes(plugin.id);
      const isResolved = resolved.plugins.includes(plugin.id);
      const isRequired = isResolved && !isRequested;
      const unavailableReason = isResolved ? "" : optionReason(catalog, selected, "plugin", plugin.id);
      input.checked = isResolved;
      input.disabled = isRequired || Boolean(unavailableReason);
      card.classList.toggle("is-checked", isResolved);
      card.classList.toggle("is-required", isRequired);
      card.classList.toggle("is-disabled", input.disabled);
      card.classList.toggle("is-unavailable", Boolean(unavailableReason));
      card.querySelector(".status-badge").textContent = isRequired ?
        pluginRequirementReason(plugin.id, resolved) : unavailableReason;
      const recommendationButton = card.querySelector(".recommend-button");
      if (recommendationButton) recommendationButton.disabled = !recommendationAvailable(plugin);
    });
    const visibleFeatures = catalog.features.filter(item => resolved.features.includes(item.id) && !item.hidden);
    showSummary(visibleFeatures, catalog.plugins.filter(item => resolved.plugins.includes(item.id)));
    const grinder = featureById.get("grinder");
    showInstallMethod(installMethod, grinder && featureRequirements(grinder, selected.firmware_ref).includes("wifi"));
    document.querySelector("#summary-ref").textContent = firmwareRefLabel(selected.firmware_ref);
    document.querySelector("#integration-note").hidden =
      !["grind-by-weight", "pressensor"].every(id => resolved.plugins.includes(id));
    document.querySelector("#pull-ota-warning").hidden = !resolved.features.includes("pull-ota");
    history.replaceState(null, "", `${location.pathname}${selectionQuery(selected)}${location.hash}`);
    selectionGeneration += 1;
    selectionController?.abort();
    selectionController = new AbortController();
    currentSelection = Object.freeze({
      firmware_ref: selected.firmware_ref,
      features: Object.freeze(resolved.features),
      plugins: Object.freeze(resolved.plugins),
      catalog_revision: catalog.catalog_revision
    });
    const generation = selectionGeneration;
    clearTimeout(statusTimer);
    clearTimeout(pollTimer);
    setStatus({state: "checking"}, generation);
    statusTimer = setTimeout(() => checkStatus(currentSelection, generation), 350);
  };

  const applySelection = (candidate, message) => {
    try {
      const requiredCandidate = withInstallRequirements(candidate);
      resolveSelection(catalog, requiredCandidate);
      selected = {
        firmware_ref: requiredCandidate.firmware_ref,
        features: [...requiredCandidate.features].sort(),
        plugins: [...requiredCandidate.plugins].sort()
      };
      render();
      if (message) showToast(message);
    } catch (error) {
      if (!(error instanceof SelectionError)) throw error;
      render();
      const item = pluginById.get(error.details.id) || featureById.get(error.details.id);
      showToast(item ? `Turn off ${item.name} before choosing that version.` :
        "These choices do not work together. Your previous choices are still selected.");
    }
  };

  document.addEventListener("click", event => {
    const button = event.target.closest("[data-recommend-plugin]");
    if (!button) return;
    const plugin = pluginById.get(button.dataset.recommendPlugin);
    const suggested = [plugin.name, ...plugin.recommends.plugins.map(id => pluginById.get(id).name),
      ...plugin.recommends.features.map(id => featureById.get(id).name)];
    if (!window.confirm(`Replace your choices with ${suggested.join(", ")} and their required settings? Your version and installation method will stay the same.`)) return;
    applySelection({
      firmware_ref: selected.firmware_ref,
      features: plugin.recommends.features,
      plugins: [plugin.id, ...plugin.recommends.plugins]
    }, `Recommended setup for ${plugin.name} selected`);
  });

  document.addEventListener("click", event => {
    const exampleButton = event.target.closest("[data-example]");
    if (exampleButton) {
      const example = exampleFor(exampleButton);
      if (!example) return;
      handbookRequest += 1;
      previewTitle.textContent = example.name;
      previewHandbook.hidden = true;
      previewImage.hidden = false;
      previewImage.alt = example.alt;
      previewImage.src = example.src;
      const caption = document.querySelector("#example-caption");
      document.querySelector("#grinder-setup").toggleAttribute("hidden", exampleButton.dataset.example !== "grind-by-weight");
      caption.textContent = example.caption;
      caption.hidden = false;
      previewDialog.showModal();
      return;
    }
    const button = event.target.closest("[data-preview-plugin]");
    if (!button) return;
    const plugin = pluginById.get(button.dataset.previewPlugin);
    if (!plugin || !validPreviewPath(plugin, plugin.presentation?.image)) return;
    handbookRequest += 1;
    previewTitle.textContent = plugin.name;
    previewHandbook.hidden = true;
    previewImage.hidden = false;
    previewImage.alt = plugin.presentation.image_alt;
    previewImage.src = plugin.presentation.image;
    previewDialog.showModal();
  });
  document.addEventListener("click", async event => {
    const button = event.target.closest("[data-handbook-plugin]");
    if (!button) return;
    const plugin = pluginById.get(button.dataset.handbookPlugin);
    if (!plugin || !validHandbookPath(plugin, plugin.presentation?.handbook)) return;
    const request = ++handbookRequest;
    previewTitle.textContent = plugin.name;
    previewImage.hidden = true;
    previewImage.removeAttribute("src");
    previewHandbook.hidden = false;
    previewHandbook.textContent = "Loading...";
    previewDialog.showModal();
    try {
      const response = await fetch(plugin.presentation.handbook);
      if (!response.ok) throw new Error("Handbook unavailable");
      const content = await response.text();
      if (request === handbookRequest && previewDialog.open) previewHandbook.textContent = content;
    } catch {
      if (request === handbookRequest && previewDialog.open) previewHandbook.textContent = "Handbook unavailable.";
    }
  });
  document.querySelector("#plugin-preview-close").addEventListener("click", () => previewDialog.close());
  previewDialog.addEventListener("close", () => {
    handbookRequest += 1;
    document.querySelector("#example-caption").hidden = true;
    document.querySelector("#grinder-setup").setAttribute("hidden", "");
    previewImage.removeAttribute("src");
    previewHandbook.textContent = "";
  });

  document.addEventListener("change", event => {
    const input = event.target;
    if (!input.matches('[data-kind="feature"], [data-kind="plugin"]')) return;
    const field = input.dataset.kind === "feature" ? "features" : "plugins";
    const values = input.checked ? [...selected[field], input.value] :
      selected[field].filter(value => value !== input.value);
    applySelection({...selected, [field]: values});
  });

  refSelect.addEventListener("change", () => applySelection({...selected, firmware_ref: refSelect.value}));
  document.querySelectorAll('[name="install-method"]').forEach(input => {
    input.checked = input.value === installMethod;
    input.addEventListener("change", () => {
      installMethod = input.value;
      fleetPanel.hidden = installMethod !== "wifi";
      try {
        localStorage.setItem(installStorageKey, JSON.stringify({version: 1, method: installMethod}));
      } catch {
      }
      applySelection(selected, installMethod === "wifi" ? "WiFi installation selected" : "USB install selected");
    });
  });
  fleetPanel.hidden = installMethod !== "wifi";
  buildButton.addEventListener("click", async () => {
    const generation = selectionGeneration;
    const selection = currentSelection;
    if (currentBuildState === "unavailable") {
      await checkStatus(selection, generation);
      return;
    }
    if (selection.firmware_ref === "main" &&
        !window.confirm("Main is only for testing, not normal use. Build testing firmware from main?")) return;
    buildButton.disabled = true;
    setStatus({state: "checking"}, generation);
    try {
      const result = await apiRequest("/api/v1/build", {
        method: "POST",
        body: JSON.stringify(selection),
        signal: selectionController.signal
      });
      if (generation !== selectionGeneration) return;
      clearCatalogReload();
      pollRemaining = 300;
      setStatus(result, generation);
    } catch (error) {
      if (error.name === "AbortError" || generation !== selectionGeneration) return;
      if (handleCatalogStale(error, generation, selection)) return;
      if (error.status === 429) {
        setStatus({state: "rate-limited"}, generation);
        showToast("Weekly build limit reached");
      } else if (error.result?.state === "failed") {
        setStatus(error.result, generation);
        showToast("Could not finish preparing your software");
      } else {
        setStatus({state: "unavailable"}, generation);
        showToast("Could not start preparing your software");
      }
    }
  });
  document.querySelector("#reset").addEventListener("click", () => {
    applySelection(defaults, "Defaults restored");
  });

  initFleet({
    apiBase,
    getReadyHash: () => installMethod === "wifi" && currentBuildState === "ready" ? currentCombinationHash : "",
    showToast,
  });
  render();
  if (invalidLink) showToast("This link is no longer valid. We restored the default choices.");
})().catch(() => {
  document.querySelector("#feature-count").textContent = "Unavailable";
  document.querySelector("#plugin-count").textContent = "Unavailable";
  document.querySelector("#status-message").textContent = "We couldn't load the software choices. Reload the page to try again.";
  document.querySelector("#build-state").textContent = "Unavailable";
  document.querySelectorAll("button, select").forEach(control => { control.disabled = true; });
});
