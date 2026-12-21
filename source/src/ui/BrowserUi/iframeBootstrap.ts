/**
 * Bootstrap script injected into the sandboxed .bui iframe document.
 *
 * The iframe has an opaque origin (sandbox="allow-scripts" without
 * allow-same-origin) and a strict CSP. It builds the `rns` facade from the
 * allowed path list sent by the host, routes calls through a MessagePort and
 * executes the user's script from a blob URL.
 */
export const BUI_IFRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; " +
  "base-uri 'none'; frame-src 'none'; object-src 'none'; worker-src 'none';";

export const BUI_IFRAME_BOOTSTRAP = `
(function () {
  "use strict";
  if (window.__buiBootstrapped) return;
  window.__buiBootstrapped = true;
  var pending = Object.create(null);
  var reqSeq = 0;
  var port = null;
  var updateListeners = new Set();
  var logListeners = new Set();
  var initialized = false;

  function showError(message) {
    try {
      var box = document.getElementById("__bui_error_box");
      if (!box) {
        box = document.createElement("pre");
        box.id = "__bui_error_box";
        box.style.cssText = "margin:8px;padding:10px;white-space:pre-wrap;word-break:break-word;font:12px/1.5 monospace;color:#fff;background:#7a1f1f;border:1px solid #c44;border-radius:4px;";
        (document.body || document.documentElement).appendChild(box);
      }
      box.textContent = String(message || "UI 脚本执行出错");
    } catch (_) {}
  }

  function describeError(value) {
    if (value && typeof value === "object" && "message" in value) return String(value.message);
    return String(value);
  }

  window.addEventListener("error", function (event) {
    showError((event.message || "脚本错误") + (event.lineno ? " (line " + event.lineno + ")" : ""));
  });
  window.addEventListener("unhandledrejection", function (event) {
    showError("未处理的 Promise 错误：" + describeError(event.reason));
  });

  function safeArgs(args) {
    var list = Array.isArray(args) ? args : [];
    var json;
    try {
      json = JSON.stringify(list);
    } catch (_) {
      throw new Error("rns 参数必须可序列化为 JSON");
    }
    if (typeof json !== "string" || json.length > 60000) throw new Error("rns 参数过大");
    return JSON.parse(json);
  }

  function rpc(path, args) {
    return new Promise(function (resolve, reject) {
      if (!port) {
        reject(new Error("rns 桥接尚未初始化"));
        return;
      }
      var id = ++reqSeq;
      pending[id] = { resolve: resolve, reject: reject };
      var payload = { type: "rpc", id: id, path: path, args: safeArgs(args) };
      try {
        port.postMessage(payload);
      } catch (error) {
        delete pending[id];
        reject(new Error("rns 调用无法发送：" + describeError(error)));
      }
    });
  }

  function makeRns(allowed) {
    var rns = {};
    function ensureGroup(parts) {
      var target = rns;
      for (var i = 0; i < parts.length - 1; i++) {
        var part = parts[i];
        if (!target[part] || typeof target[part] !== "object") target[part] = {};
        target = target[part];
      }
      return target;
    }
    for (var i = 0; i < allowed.length; i++) {
      (function (full) {
        var parts = String(full).split(".");
        if (parts.length < 1 || parts.some(function (p) { return !p; })) return;
        var parent = ensureGroup(parts);
        var method = parts[parts.length - 1];
        parent[method] = function () {
          return rpc(parts.slice(), Array.prototype.slice.call(arguments));
        };
      })(allowed[i]);
    }
    if (rns.port && typeof rns.port === "object") {
      rns.port.getHandle = function (portNumber) {
        return {
          write: function (data) { return rpc(["port", "write"], [portNumber, data]); },
          tryWrite: function (data) { return rpc(["port", "tryWrite"], [portNumber, data]); },
          read: function () { return rpc(["port", "read"], [portNumber]); },
          peek: function () { return rpc(["port", "peek"], [portNumber]); },
          nextWrite: function () { return rpc(["port", "nextWrite"], [portNumber]); },
          clear: function () { return rpc(["port", "clear"], [portNumber]); },
          isEmpty: function () { return rpc(["port", "isEmpty"], [portNumber]); },
          isFull: function () { return rpc(["port", "isFull"], [portNumber]); },
        };
      };
    }
    rns.setTitle = function (title) {
      if (typeof title !== "string") throw new Error("rns.setTitle 参数必须是字符串");
      port && port.postMessage({ type: "setTitle", title: title.slice(0, 200) });
    };
    rns.onUpdate = function (callback) {
      if (typeof callback !== "function") return function () {};
      updateListeners.add(callback);
      return function () { updateListeners.delete(callback); };
    };
    rns.onLog = function (callback) {
      if (typeof callback !== "function") return function () {};
      logListeners.add(callback);
      return function () { logListeners.delete(callback); };
    };
    return rns;
  }

  function applyTheme(theme) {
    if (!theme || typeof theme !== "object") return;
    var root = document.documentElement;
    if (root && root.style) {
      root.style.background = theme.backgroundprimary || "#0b0e14";
      if (document.body && document.body.style) {
        document.body.style.background = theme.backgroundprimary || "#0b0e14";
        document.body.style.color = theme.primary || "#e6e6e6";
      }
      var keys = Object.keys(theme);
      for (var i = 0; i < keys.length; i++) {
        if (typeof theme[keys[i]] === "string") root.style.setProperty("--bui-" + keys[i], theme[keys[i]]);
      }
    }
  }

  function runUserCode(code) {
    if (typeof code !== "string") return;
    var blob = new Blob([code], { type: "text/javascript" });
    var url = URL.createObjectURL(blob);
    var script = document.createElement("script");
    script.src = url;
    script.onload = function () { URL.revokeObjectURL(url); };
    script.onerror = function () { showError("无法加载 UI 脚本"); URL.revokeObjectURL(url); };
    (document.body || document.documentElement).appendChild(script);
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || initialized) return;
    var msg = event.data;
    if (!msg || msg.type !== "bui:init") return;
    var transferred = event.ports && event.ports[0];
    if (!transferred) return;
    initialized = true;
    port = transferred;
    port.onmessage = function (portEvent) {
      var data = portEvent.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "rpcResult") {
        var entry = pending[data.id];
        if (!entry) return;
        delete pending[data.id];
        if (Array.isArray(data.logs)) {
          for (var i = 0; i < data.logs.length; i++) {
            var line = String(data.logs[i]);
            logListeners.forEach(function (cb) { try { cb(line); } catch (_) {} });
          }
        }
        if (data.ok) entry.resolve(data.value);
        else entry.reject(new Error(String(data.error || "rns 调用失败")));
      } else if (data.type === "update") {
        updateListeners.forEach(function (cb) { try { cb(); } catch (error) { showError(describeError(error)); } });
      } else if (data.type === "theme") {
        applyTheme(data.theme);
      }
    };
    if (typeof port.start === "function") port.start();
    applyTheme(msg.theme);
    var rns = makeRns(Array.isArray(msg.allowed) ? msg.allowed : []);
    try {
      Object.defineProperty(rns, "args", { value: Array.isArray(msg.args) ? msg.args.slice() : [], enumerable: true });
      Object.defineProperty(rns, "hostname", { value: String(msg.hostname || ""), enumerable: true });
      Object.defineProperty(rns, "filename", { value: String(msg.filename || ""), enumerable: true });
      Object.defineProperty(rns, "theme", { value: msg.theme && typeof msg.theme === "object" ? msg.theme : {}, enumerable: true });
    } catch (_) {}
    window.rns = rns;
    runUserCode(msg.code);
  });

  window.parent.postMessage({ type: "bui:ready" }, "*");
})();
`;
