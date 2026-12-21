// Initialize the verified account before the game's synchronous storage reads.
const saveKeys = ["savestates", "settings"];
const endpoint = "/api/account-save";
const root = document.getElementById("root");
const entry = document.querySelector("script[data-tsuki-entry]").dataset.tsukiEntry;
const panel = document.createElement("div");
panel.className = "config";
panel.id = "tsuki-account-saves";
panel.setAttribute("aria-label", "账号存档");
const name = document.createElement("div");
name.className = "config-name";
const status = document.createElement("span");
status.setAttribute("role", "status");
name.append(status);
const actions = document.createElement("div");
actions.className = "config-actions";
const controls = document.createElement("div");
controls.className = "config-btns";
actions.append(controls);
panel.append(name, actions);
let buttonClass = "btn config-btn";
let settingsObserver;

function placePanel() {
  const saveRow = root.querySelector("#config-layout .config-btn.erase")?.closest(".config");
  if (!saveRow || saveRow.closest("#layer-config:not(.show)")) {
    panel.remove();
    return;
  }
  if (saveRow.nextElementSibling === panel) return;
  buttonClass = saveRow.querySelector(".config-btn:not(.erase)").className;
  for (const control of controls.children) control.className = buttonClass;
  saveRow.after(panel);
}

function button(text, action) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = buttonClass;
  control.setAttribute("nav-auto", "1");
  control.textContent = text;
  control.style.minWidth = "min(110px, 100%)";
  control.style.whiteSpace = "normal";
  control.style.overflowWrap = "anywhere";
  control.addEventListener("click", action);
  controls.append(control);
  return control;
}

function show(message) {
  status.textContent = message;
}

function hideGame() {
  root.style.visibility = "hidden";
  root.inert = true;
}

function showRecovery(message, action) {
  settingsObserver?.disconnect();
  hideGame();
  root.style.display = "none";
  const recovery = document.createElement("main");
  recovery.style.cssText = "width:100%;min-height:100dvh;display:grid;place-content:center;text-align:center";
  controls.replaceChildren();
  recovery.append(panel);
  document.body.append(recovery);
  show(message);
  button(action, () => location.reload()).focus();
}

function download(values, filename) {
  const saves = values.savestates ? JSON.parse(values.savestates) : {};
  const payload = {
    version: saves.version,
    settings: values.settings ? JSON.parse(values.settings) : {},
    saveStates: saves.saveStates ?? [],
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function read(headers = {}) {
  return fetch(endpoint, {headers, cache: "no-store", credentials: "same-origin", redirect: "manual"});
}

function mergeLegacy(values, legacy) {
  if (legacy.savestates) {
    const old = JSON.parse(legacy.savestates);
    const current = values.savestates ? JSON.parse(values.savestates) : {saveStates: []};
    const savedIds = new Set(current.saveStates.map(save => save?.id ?? save?.date));
    const saveStates = [...current.saveStates];
    for (const save of old.saveStates) {
      const id = save?.id ?? save?.date;
      if (id == null || savedIds.has(id)) continue;
      savedIds.add(id);
      saveStates.push(save);
    }
    if (saveStates.length !== current.saveStates.length) {
      values.savestates = JSON.stringify({...old, ...current, saveStates});
    }
  }
  if (legacy.settings) {
    const old = JSON.parse(legacy.settings);
    const current = values.settings ? JSON.parse(values.settings) : {};
    const settings = {...old, ...current};
    for (const key of ["completedScenes", "eventImages"]) {
      const currentItems = Array.isArray(current[key]) ? current[key] : [];
      const oldItems = Array.isArray(old[key]) ? old[key] : [];
      if (currentItems.length || oldItems.length) settings[key] = [...new Set([...currentItems, ...oldItems])];
    }
    values.settings = JSON.stringify(settings);
  }
}

function sessionLost(response) {
  return response.type === "opaqueredirect" || [401, 403, 409].includes(response.status);
}

async function initialize() {
  show("正在读取账号存档…");
  const response = await read();
  if (!response.ok) throw new Error("Unable to read account saves");
  const {account, revision: firstRevision, values: initial} = await response.json();
  const values = {...initial};
  let revision = firstRevision;
  let baseline = JSON.stringify(values);
  let timer;
  let saving = false;
  let stopped = false;
  let conflict = false;
  let checking = false;
  let recheckingRestoredPage = false;
  let reloadAfterSync = false;
  const store = window.localStorage;
  const nativeGet = Storage.prototype.getItem;
  const nativeSet = Storage.prototype.setItem;
  const nativeRemove = Storage.prototype.removeItem;
  const nativeClear = Storage.prototype.clear;
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("tsuki-account-save") : null;
  const legacy = {};
  for (const key of saveKeys) {
    const raw = nativeGet.call(store, key);
    if (raw === null) continue;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)
          && (key !== "savestates" || Array.isArray(parsed.saveStates))) legacy[key] = raw;
    } catch {
      // The original local value remains untouched.
    }
  }

  const pending = () => JSON.stringify(values) !== baseline;
  function warnIfPending(event) {
    event.preventDefault();
    event.returnValue = "";
  }
  function trackPending() {
    if (pending()) window.addEventListener("beforeunload", warnIfPending);
    else window.removeEventListener("beforeunload", warnIfPending);
  }
  function lock() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    // The browser is now serving another account. Do not expose the old draft.
    for (const key of saveKeys) delete values[key];
    baseline = "{}";
    window.removeEventListener("beforeunload", warnIfPending);
    showRecovery("登录身份已变化或会话已过期。", "重新进入");
  }
  function conflictNotice() {
    conflict = true;
    show("云端已有其他设备的新存档。本机改动尚未同步。");
    button("导出本机改动", () => download(values, "tsuki-未同步存档.thfull"));
    button("读取云端版本", () => location.reload());
  }
  function schedule(delay = 350) {
    if (stopped || conflict || !pending()) return;
    clearTimeout(timer);
    trackPending();
    show("正在同步存档…");
    timer = setTimeout(flush, delay);
  }

  async function flush() {
    if (stopped || conflict || saving || !pending()) return;
    const snapshot = JSON.stringify(values);
    saving = true;
    try {
      const result = await fetch(endpoint, {
        method: "PUT", cache: "no-store", credentials: "same-origin", redirect: "manual",
        headers: {
          "Content-Type": "application/json",
          "X-Tsuki-Account": account,
          "If-Match": '"' + revision + '"',
        },
        body: '{"values":' + snapshot + '}',
      });
      if (stopped) return;
      if (sessionLost(result)) return lock();
      if (result.status === 412) return conflictNotice();
      if (result.status === 413) {
        conflict = true;
        show("当前存档超过服务器容量，尚未同步。");
        button("导出存档", () => download(values, "tsuki-未同步存档.thfull"));
        return;
      }
      if (!result.ok) throw new Error("Save request failed");
      const saved = await result.json();
      if (stopped) return;
      revision = saved.revision;
      baseline = snapshot;
      trackPending();
      channel?.postMessage({account, revision});
      if (pending()) schedule(0);
      else if (reloadAfterSync) location.reload();
      else show("账号存档已同步");
    } catch {
      if (!stopped) {
        show("连接中断，存档待同步…");
        timer = setTimeout(flush, 4000);
      }
    } finally {
      saving = false;
    }
  }

  Storage.prototype.getItem = function getItem(key) {
    key = String(key);
    if (this === store && saveKeys.includes(key)) return values[key] ?? null;
    return nativeGet.call(this, key);
  };
  Storage.prototype.setItem = function setItem(key, value) {
    key = String(key);
    if (this !== store || !saveKeys.includes(key)) return nativeSet.call(this, key, value);
    if (stopped || values[key] === String(value)) return;
    values[key] = String(value);
    schedule();
  };
  Storage.prototype.removeItem = function removeItem(key) {
    key = String(key);
    if (this !== store || !saveKeys.includes(key)) return nativeRemove.call(this, key);
    // The game's full-save import removes this key before asynchronous conversion.
    // It writes a new complete value on success, including for an empty import.
    if (stopped || key === "savestates") return;
    delete values[key];
    schedule();
  };
  Storage.prototype.clear = function clear() {
    if (this !== store) return nativeClear.call(this);
    if (stopped) return;
    for (const key of saveKeys) delete values[key];
    for (let index = store.length - 1; index >= 0; index--) {
      const key = store.key(index);
      if (!saveKeys.includes(key)) nativeRemove.call(store, key);
    }
    schedule(0);
  };

  async function recheck() {
    if (stopped || checking || document.hidden) return;
    checking = true;
    try {
      const result = await read({"X-Tsuki-Account": account, "If-None-Match": '"' + revision + '"'});
      if (sessionLost(result)) return lock();
      if (result.status !== 304) {
        if (!result.ok) return;
        const remote = await result.json();
        if (remote.account !== account) return lock();
        if (!pending() && !saving && remote.revision > revision) return location.reload();
      }
      if (recheckingRestoredPage) {
        recheckingRestoredPage = false;
        root.style.removeProperty("visibility");
        root.inert = false;
      }
    } catch {
      // The next focus or periodic check will retry.
    } finally {
      checking = false;
    }
  }

  channel?.addEventListener("message", ({data}) => {
    if (data?.account && data.account !== account) lock();
    else if (data?.revision > revision) void recheck();
  });
  channel?.postMessage({account, revision});
  addEventListener("focus", recheck);
  addEventListener("pagehide", (event) => {
    if (event.persisted) {
      recheckingRestoredPage = true;
      hideGame();
    }
  });
  addEventListener("pageshow", recheck);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && pending() && !stopped && !conflict) void flush();
    else void recheck();
  });
  setInterval(recheck, 30000);

  show("账号存档已连接");
  button("退出登录", () => location.assign("/cdn-cgi/access/logout"));
  if (Object.keys(legacy).length) {
    button("导出本机旧档", () => download(legacy, "tsuki-本机旧档.thfull"));
    const migrate = button("合并本机旧档到当前账号", async () => {
      if (stopped || conflict || saving || pending()) {
        show("当前存档有待处理的同步，请处理后再合并。");
        return;
      }
      mergeLegacy(values, legacy);
      if (!pending()) {
        show("当前账号已包含可合并的旧档。");
        return;
      }
      migrate.disabled = true;
      reloadAfterSync = true;
      trackPending();
      await flush();
    });
  }
  settingsObserver = new MutationObserver(placePanel);
  settingsObserver.observe(root, {childList: true, subtree: true, attributes: true, attributeFilter: ["class"]});
  await import(entry);
  placePanel();
}

initialize().catch(() => showRecovery("暂时无法加载账号存档。", "重试"));
