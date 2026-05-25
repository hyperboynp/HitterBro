


(function () {
  'use strict';

  window.__VORTEX_PROXY_LOADED = true;

  let proxyEnabled = false;
  let proxyString = "";
  let proxyInfo = {
    ip: "",
    response_time_ms: 0,
    country_name: "",
    country_code: "",
    ip_type: ""
  };
  let proxyAutoLoadDone = false;

  function sendToBackground(payload) {
    return new Promise((resolve, reject) => {
      const requestId = Math.random().toString(36).substring(2);
      const handler = (event) => {
        if (event.data && event.data.type === "VORTEX_FROM_BACKGROUND" && event.data.requestId === requestId) {
          window.removeEventListener("message", handler);
          resolve(event.data.response);
        }
      };
      window.addEventListener("message", handler);
      window.postMessage({ type: "VORTEX_TO_BACKGROUND", requestId, payload }, "*");
      setTimeout(() => {
        window.removeEventListener("message", handler);
        reject(new Error("Background request timeout"));
      }, 60000);
    });
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function checkProxyLive(proxyStr, retries) {
    if (retries === undefined) retries = 3;

    if (!proxyStr || !proxyStr.trim()) {
      return { success: false, error: "Proxy string is empty" };
    }

    const parts = proxyStr.trim().split(':');
    if (parts.length < 4) {

      if (proxyStr.includes('@')) {
        const atIndex = proxyStr.lastIndexOf('@');
        const authPart = proxyStr.substring(0, atIndex);
        const hostPart = proxyStr.substring(atIndex + 1);
        const authParts = authPart.split(':');
        const hostParts = hostPart.split(':');
        if (authParts.length >= 2 && hostParts.length >= 2) {
          proxyStr = `${hostParts[0]}:${hostParts[1]}:${authParts[0]}:${authParts.slice(1).join(':')}`;
        } else {
          return { success: false, error: "Invalid proxy format. Use host:port:user:pass" };
        }
      } else {
        return { success: false, error: "Invalid proxy format. Use host:port:user:pass" };
      }
    }

    let lastError = null;
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const result = await sendToBackground({ type: "CHECK_PROXY_LIVE", proxy: proxyStr });
        if (result && result.success === true) {
          return result;
        }
        lastError = result;
        if (result && result.error && result.error !== "Failed to fetch") {
          return result;
        }
      } catch (e) {
        lastError = { success: false, error: e.message || "Background request failed" };
      }

      if (attempt < retries - 1) {
        await delay(1500 * (attempt + 1));
      }
    }

    return lastError || { success: false, error: "Proxy check failed after retries" };
  }

  function parseProxyFormat(proxyStr) {
    if (!proxyStr) return null;
    proxyStr = proxyStr.trim();
    const result = { user: null, password: null, host: null, port: null, raw: proxyStr };

    try {
      if (proxyStr.includes('@')) {

        const atIndex = proxyStr.lastIndexOf('@');
        const authPart = proxyStr.substring(0, atIndex);
        const hostPart = proxyStr.substring(atIndex + 1);

        const firstColon = authPart.indexOf(':');
        if (firstColon > 0) {
          result.user = authPart.substring(0, firstColon);
          result.password = authPart.substring(firstColon + 1);
        }

        const lastColon = hostPart.lastIndexOf(':');
        if (lastColon > 0) {
          result.host = hostPart.substring(0, lastColon);
          result.port = parseInt(hostPart.substring(lastColon + 1));
        }
      } else {
        const parts = proxyStr.split(':');
        if (parts.length >= 4) {

          const firstIsHost = parts[0].includes('.') || /^\d+$/.test(parts[0]);

          if (firstIsHost) {

            result.host = parts[0];
            result.port = parseInt(parts[1]);
            result.user = parts[2];
            result.password = parts.slice(3).join(':');
          } else {

            result.user = parts[0];
            result.password = parts.slice(1, -2).join(':');
            result.host = parts[parts.length - 2];
            result.port = parseInt(parts[parts.length - 1]);
          }
        }
      }
    } catch (e) {
      return null;
    }

    if (!result.host || !result.port || isNaN(result.port)) return null;
    return result;
  }

  function obfuscateProxy(proxyStr) {
    if (!proxyStr) return "Not set";
    const parsed = parseProxyFormat(proxyStr);
    if (!parsed) return "Invalid";

    let display = `${parsed.host}:${parsed.port}`;
    if (parsed.user) {
      display = `${parsed.user.substring(0, 3)}***@${display}`;
    }
    return display;
  }

  var K = window.VortexKeys || {};

  function loadProxySettings() {
    proxyEnabled = localStorage.getItem(K.PROXY_ENABLED) === "true";
    proxyString = localStorage.getItem(K.PROXY_STRING) || "";
    const savedProxyInfo = localStorage.getItem(K.PROXY_INFO);
    if (savedProxyInfo) {
      try {
        proxyInfo = JSON.parse(savedProxyInfo);
      } catch (e) {
        proxyInfo = { ip: "", response_time_ms: 0, country_name: "", country_code: "", ip_type: "" };
      }
    }
  }

  function saveProxySettings() {
    localStorage.setItem(K.PROXY_ENABLED, proxyEnabled ? "true" : "false");
    localStorage.setItem(K.PROXY_STRING, proxyString);
    localStorage.setItem(K.PROXY_INFO, JSON.stringify(proxyInfo));

    var proxyData = {};
    proxyData[K.PROXY_ENABLED] = proxyEnabled;
    proxyData[K.PROXY_STRING] = proxyString;
    proxyData[K.PROXY_INFO] = proxyInfo;
    window.postMessage({
      type: 'VORTEX_STORAGE_REQUEST',
      requestId: 'proxy_' + Date.now(),
      action: 'SET',
      data: proxyData
    }, '*');
  }

  function clearSavedProxy(reason, showWarningFn, updateBottomIpBarFn, fetchRealIpFn) {
    const oldProxy = proxyString;
    proxyString = "";
    proxyEnabled = false;
    proxyInfo = { ip: "", response_time_ms: 0, country_name: "", country_code: "", ip_type: "" };
    saveProxySettings();

    window.postMessage({ type: 'CLEAR_PROXY' }, '*');

    const proxyBtn = document.getElementById("proxyViewBtn");
    if (proxyBtn) {
      proxyBtn.textContent = "Set";
    }

    if (updateBottomIpBarFn) updateBottomIpBarFn("", false);
    if (fetchRealIpFn) fetchRealIpFn();

    const displayProxy = obfuscateProxy(oldProxy);
    if (showWarningFn) {
      showWarningFn(`🗑️ Saved proxy removed\n${displayProxy}\nReason: ${reason}`, "error");
    }
  }

  function clearSavedProxyQuiet(reason, updateBottomIpBarFn, fetchRealIpFn) {
    proxyString = "";
    proxyEnabled = false;
    proxyInfo = { ip: "", response_time_ms: 0, country_name: "", country_code: "", ip_type: "" };
    saveProxySettings();

    window.postMessage({ type: 'CLEAR_PROXY' }, '*');

    const proxyBtn = document.getElementById("proxyViewBtn");
    if (proxyBtn) {
      proxyBtn.textContent = "Set";
    }

    if (updateBottomIpBarFn) updateBottomIpBarFn("", false);
    if (fetchRealIpFn) fetchRealIpFn();
  }

  async function autoLoadAndVerifyProxy(updateBottomIpBarFn, fetchRealIpFn) {
    if (proxyAutoLoadDone) return;
    proxyAutoLoadDone = true;

    // Load saved proxy settings
    loadProxySettings();

    // If no saved proxy, clear and update UI
    if (!proxyString || !proxyEnabled) {
      window.postMessage({ type: 'CLEAR_PROXY' }, '*');
      if (updateBottomIpBarFn) updateBottomIpBarFn("", false);
      if (fetchRealIpFn) fetchRealIpFn();
      return;
    }

    const proxyStatus = document.getElementById("ipBarProxyStatus");
    if (proxyStatus) {
      proxyStatus.textContent = "• Checking...";
      proxyStatus.className = "ip-bar-value status-checking";
    }

    // Wait briefly for service worker and content script relay to initialize
    await delay(800);

    try {
      // Check if saved proxy is live (with retry logic)
      const checkResult = await checkProxyLive(proxyString);

      if (checkResult && checkResult.success === true) {
        // Proxy is LIVE - Apply it
        proxyInfo = {
          ip: checkResult.proxy_ip || "",
          response_time_ms: checkResult.response_time_ms || 0,
          country_name: checkResult.country_name || "",
          country_code: checkResult.country_code || "",
          ip_type: checkResult.ip_type || ""
        };
        saveProxySettings();

        window.postMessage({ type: 'APPLY_PROXY', proxy: proxyString }, '*');

        const applyResult = await new Promise((resolve) => {
          const handler = (event) => {
            if (event.data && event.data.type === 'PROXY_RESULT' && event.data.action === 'apply') {
              window.removeEventListener('message', handler);
              resolve(event.data);
            }
          };
          window.addEventListener('message', handler);
          setTimeout(() => {
            window.removeEventListener('message', handler);
            resolve({ success: true });
          }, 10000);
        });

        const proxyBtn = document.getElementById("proxyViewBtn");
        if (proxyBtn) {
          proxyBtn.textContent = proxyString ? "View" : "Set";
        }

        if (updateBottomIpBarFn) updateBottomIpBarFn(checkResult.proxy_ip, true);
      } else {
        // Proxy is DEAD - Clear it
        window.postMessage({ type: 'CLEAR_PROXY' }, '*');
        clearSavedProxyQuiet(checkResult?.error || "Proxy connection failed", updateBottomIpBarFn, fetchRealIpFn);
      }
    } catch (e) {
      // On error - Clear proxy
      window.postMessage({ type: 'CLEAR_PROXY' }, '*');
      clearSavedProxyQuiet(e.message || "Proxy verification error", updateBottomIpBarFn, fetchRealIpFn);
    }
  }

  loadProxySettings();

  window.VortexProxy = {

    get enabled() { return proxyEnabled; },
    set enabled(val) { proxyEnabled = val; },
    get string() { return proxyString; },
    set string(val) { proxyString = val; },
    get info() { return proxyInfo; },
    set info(val) { proxyInfo = val; },

    checkProxyLive,
    parseProxyFormat,
    obfuscateProxy,
    loadProxySettings,
    saveProxySettings,
    clearSavedProxy,
    clearSavedProxyQuiet,
    autoLoadAndVerifyProxy
  };

})();
