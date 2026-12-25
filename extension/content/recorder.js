// Runs on the named app only, after a person agrees. It notices which screen is
// open and which button is pressed. It has no keyboard or form listeners.
(() => {
  if (globalThis.__usageCount) return;
  globalThis.__usageCount = true;
  const top = window === window.top;
  const BUTTON = "button,[role=button],[role=menuitem],[role=tab],input[type=submit],input[type=button],summary,a[href]";
  const RECORD = "tbody tr,[role=row],[role=gridcell],[role=option],[role=listitem]";
  let badge = null;
  let lastSeen = "";

  async function send(message) {
    let state = "off";
    try { state = await chrome.runtime.sendMessage(message); show(state); } catch { show("off"); }
    return state;
  }

  function opened() {
    if (!top || document.visibilityState !== "visible") return false;
    const url = location.href;
    // On an SAP launchpad the part after "&/" is a place inside the open app, and changes with every filter.
    const screen = url.replace(/^([^#]*#\w+-.*?)&\/.*$/, "$1");
    // A tab left open counts once more on each new day it is looked at.
    const seen = `${new Date().toDateString()} ${screen}`;
    if (seen === lastSeen) return false;
    lastSeen = seen;
    // Opened while counting is paused: not counted, so it can still count after that.
    send({ type: "use", kind: "open", url }).then((state) => { if (state !== "on" && lastSeen === seen) lastSeen = ""; });
    return true;
  }

  // Counting was started, paused, resumed, or stopped, here or elsewhere.
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "counting") return;
    show(message.state);
    if (message.state === "on") opened(); else if (message.state === "off") lastSeen = "";
  });

  document.addEventListener("click", (event) => {
    if (!event.isTrusted) return;
    const path = event.composedPath().filter((node) => node instanceof Element);
    if (path.includes(badge)) return;
    const button = path.find((node) => node.matches(BUTTON));
    if (!button) return;
    opened();
    // A row or an option often carries a customer's name, so its words are never read.
    const record = path.some((node) => node.matches(RECORD));
    const label = record ? "" : (button.getAttribute("aria-label")?.trim().split("\n")[0] || button.innerText || button.value || button.title || "").slice(0, 80);
    send({ type: "use", kind: "press", url: location.href, label });
  }, true);

  globalThis.navigation?.addEventListener("currententrychange", () => setTimeout(opened, 0));
  // A page that Chrome had put aside may have missed a change, so it asks.
  document.addEventListener("visibilitychange", () => { if (!opened() && top && document.visibilityState === "visible") send({ type: "state" }); });

  function show(state) {
    if (!top) return;
    if (state === "off") { badge?.remove(); badge = null; return; }
    if (!badge) {
      badge = document.createElement("saas-usage-count");
      const root = badge.attachShadow({ mode: "closed" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`:host{all:initial;position:fixed;z-index:2147483647;right:16px;bottom:16px}
        div{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-radius:999px;background:#1c1b19;color:#fff;font:14px/1.3 system-ui,sans-serif;box-shadow:0 2px 10px #0005}
        i{width:9px;height:9px;border-radius:50%;background:#ef7b72}.paused i{background:none;border:2px solid #a09c93;width:6px;height:6px}
        button{font:inherit;color:#1c1b19;background:#fff;border:0;border-radius:999px;padding:4px 12px;cursor:pointer}button:focus-visible{outline:3px solid #8fb0ff}`);
      root.adoptedStyleSheets = [sheet];
      const box = document.createElement("div");
      const text = document.createElement("span");
      const button = document.createElement("button");
      box.append(document.createElement("i"), text, button);
      root.append(box);
      let action = "pause";
      // It asks for what the button says, so an old badge cannot do the opposite.
      button.addEventListener("click", () => send({ type: action }));
      badge.update = (paused) => {
        action = paused ? "resume" : "pause";
        box.className = paused ? "paused" : "";
        text.textContent = paused ? "Counting is paused" : "Counting screens and buttons";
        button.textContent = paused ? "Resume" : "Pause";
      };
    }
    badge.update(state === "paused");
    if (!badge.isConnected) document.documentElement.append(badge);
  }

  if (document.readyState === "complete") opened(); else addEventListener("load", opened);
})();
