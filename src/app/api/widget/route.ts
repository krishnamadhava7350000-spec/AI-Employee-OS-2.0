export const dynamic = "force-static";

const WIDGET_SCRIPT = `(function () {
  if (window.__aeoWidgetLoaded) return;
  var script = document.currentScript;
  var employeeId = script && script.getAttribute("data-employee");
  if (!employeeId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId)) return;

  var origin;
  try {
    origin = new URL(script.src, window.location.href).origin;
  } catch (error) {
    return;
  }

  window.__aeoWidgetLoaded = true;
  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Open chat");
  button.setAttribute("aria-expanded", "false");
  button.textContent = "Chat";
  button.style.cssText = [
    "position:fixed",
    "right:20px",
    "bottom:20px",
    "z-index:2147483000",
    "border:0",
    "border-radius:0.55rem",
    "padding:13px 20px",
    "background:#a8e8cd",
    "color:#122b23",
    "font:600 14px/1 system-ui,-apple-system,Segoe UI,sans-serif",
    "cursor:pointer",
    "box-shadow:0 12px 30px rgba(0,0,0,.35)"
  ].join(";");

  var frame = document.createElement("iframe");
  frame.id = "aeo-chat-" + employeeId;
  button.setAttribute("aria-controls", frame.id);
  frame.title = "AI assistant";
  frame.setAttribute("allow", "clipboard-write; microphone");
  frame.style.cssText = [
    "position:fixed",
    "right:20px",
    "bottom:84px",
    "z-index:2147483000",
    "display:none",
    "width:min(380px,calc(100vw - 32px))",
    "height:min(620px,calc(100dvh - 120px))",
    "border:0",
    "border-radius:16px",
    "background:#101819",
    "box-shadow:0 24px 70px rgba(0,0,0,.55)"
  ].join(";");

  button.addEventListener("click", function () {
    var open = frame.style.display === "block";
    if (!open && !frame.hasAttribute("src")) {
      frame.src = origin + "/embed/" + encodeURIComponent(employeeId);
    }
    frame.style.display = open ? "none" : "block";
    button.textContent = open ? "Chat" : "Close";
    button.setAttribute("aria-label", open ? "Open chat" : "Close chat");
    button.setAttribute("aria-expanded", open ? "false" : "true");
  });

  function mount() {
    document.body.appendChild(button);
    document.body.appendChild(frame);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();`;

export function GET() {
  return new Response(WIDGET_SCRIPT, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
