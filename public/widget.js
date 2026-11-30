(function () {
  "use strict";

  function init() {
    try {
      var script =
        document.currentScript ||
        (function () {
          var scripts = document.getElementsByTagName("script");
          return scripts[scripts.length - 1];
        })();

      if (!script) return;

      var botId = script.getAttribute("data-bot-id") || "";
      var src = script.getAttribute("src") || "";
      if (!src) return;

      var origin = new URL(src, window.location.href).origin;
      var embedUrl = origin + "/widget/embed" + (botId ? "?botId=" + encodeURIComponent(botId) : "");

      var defaultConfig = {
        bubble_color: "#22C55E",
        bubble_icon: "\uD83D\uDCAC",
        bubble_icon_url: "",
        company_logo_url: ""
      };

      var BUBBLE_SIZES = { small: 44, medium: 52, large: 60 };

      function bubbleSize(c) {
        return BUBBLE_SIZES[c && c.bubble_size] || BUBBLE_SIZES.medium;
      }

      function isLeft(c) {
        return !!c && c.bubble_position === "bottom-left";
      }

      function ensureStyles() {
        if (document.getElementById("ai-widget-pulse-style")) return;
        var style = document.createElement("style");
        style.id = "ai-widget-pulse-style";
        style.textContent =
          "@keyframes ai-widget-pulse{0%,100%{opacity:0.4;transform:scale(0.9)}50%{opacity:1;transform:scale(1.1)}}" +
          "@keyframes ai-widget-bubble-pulse{0%,100%{opacity:1}50%{opacity:0.75}}";
        (document.head || document.documentElement).appendChild(style);
      }

      // Config values come from the API: never inject them as HTML or raw CSS.
      function setIcon(el, c) {
        el.textContent = (c && c.bubble_icon) || defaultConfig.bubble_icon;
      }

      function isSafeUrl(value) {
        if (!value || typeof value !== "string") return false;
        try {
          var u = new URL(value, window.location.href);
          return u.protocol === "https:" || u.protocol === "http:";
        } catch (e) {
          return false;
        }
      }

      function buildLoadingBubble() {
        var bubble = document.createElement("button");
        bubble.setAttribute("type", "button");
        bubble.setAttribute("aria-label", "Loading chat");
        bubble.style.cssText =
          "width:48px;height:48px;border-radius:50%;border:none;cursor:wait;background:rgba(0,0,0,0.06);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 12px rgba(0,0,0,0.12);overflow:hidden;";
        var dot = document.createElement("span");
        dot.style.cssText =
          "width:6px;height:6px;border-radius:50%;background:rgba(0,0,0,0.25);animation:ai-widget-pulse 1s ease-in-out infinite;";
        bubble.appendChild(dot);
        ensureStyles();
        return bubble;
      }

      function buildBubble(config) {
        var c = config || defaultConfig;
        var bg = c.bubble_color || defaultConfig.bubble_color;
        var size = bubbleSize(c);
        var bubble = document.createElement("button");
        bubble.setAttribute("type", "button");
        bubble.setAttribute("aria-label", c.tooltip_text || "Open chat");
        var logoUrl = c.company_logo_url || c.bubble_icon_url || "";
        if (!isSafeUrl(logoUrl)) logoUrl = "";
        // The API returns real booleans.
        var useLogoAsBubble = c.use_logo_as_bubble === true;
        if (logoUrl && useLogoAsBubble) {
          bubble.style.cssText =
            "border-radius:50%;border:2px solid rgba(255,255,255,0.9);cursor:pointer;background:transparent;padding:0;overflow:hidden;display:block;box-shadow:0 2px 12px rgba(0,0,0,0.2);transition:transform 0.2s ease, box-shadow 0.2s ease;";
          bubble.style.width = size + "px";
          bubble.style.height = size + "px";
          var img = document.createElement("img");
          img.src = logoUrl;
          img.alt = "Chat";
          img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
          img.onerror = function () {
            bubble.style.background = bg;
            bubble.style.border = "none";
            setIcon(bubble, c);
          };
          bubble.appendChild(img);
        } else {
          bubble.style.cssText =
            "border-radius:50%;border:none;cursor:pointer;color:#fff;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 12px rgba(0,0,0,0.15);transition:transform 0.2s ease, box-shadow 0.2s ease;overflow:hidden;";
          bubble.style.background = bg;
          bubble.style.width = size + "px";
          bubble.style.height = size + "px";
          bubble.style.fontSize = Math.round(size * 0.42) + "px";
          if (logoUrl) {
            var smallImg = document.createElement("img");
            smallImg.src = logoUrl;
            smallImg.alt = "Chat";
            smallImg.style.cssText = "object-fit:cover;border-radius:50%;";
            smallImg.style.width = Math.round(size * 0.5) + "px";
            smallImg.style.height = Math.round(size * 0.5) + "px";
            smallImg.onerror = function () {
              setIcon(bubble, c);
            };
            bubble.appendChild(smallImg);
          } else {
            setIcon(bubble, c);
          }
        }
        bubble.onmouseover = function () {
          bubble.style.transform = "scale(1.08)";
          bubble.style.boxShadow = "0 4px 16px rgba(0,0,0,0.2)";
        };
        bubble.onmouseout = function () {
          bubble.style.transform = "scale(1)";
          bubble.style.boxShadow = "0 2px 12px rgba(0,0,0,0.15)";
        };
        if (c.bubble_animation === true) {
          ensureStyles();
          bubble.style.animation = "ai-widget-bubble-pulse 2s ease-in-out infinite";
        }
        return bubble;
      }

      function run() {
        if (!document.body) {
          setTimeout(run, 10);
          return;
        }

        var container = document.createElement("div");
        container.id = "ai-support-widget-root";
        container.style.cssText =
          "position:fixed;bottom:20px;right:20px;z-index:2147483647;font-family:system-ui,sans-serif;";

        var wrapper = document.createElement("div");
        wrapper.style.cssText =
          "position:absolute;bottom:52px;right:0;width:360px;height:520px;transform-origin:bottom right;transform:scale(0);opacity:0;transition:transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.22s ease;pointer-events:none;";

        var iframe = document.createElement("iframe");
        iframe.title = "AI Support Chat";
        iframe.style.cssText =
          "width:100%;height:100%;border:none;border-radius:16px;box-shadow:0 20px 50px rgba(15,23,42,0.4);background:#fff;display:block;";

        var tooltip = document.createElement("div");
        tooltip.style.cssText =
          "position:absolute;white-space:nowrap;background:#1F2937;color:#fff;font-size:12px;padding:6px 10px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.2);pointer-events:none;display:none;";

        var open = false;
        var loaded = false;

        // Position, window placement and tooltip follow the saved settings.
        function applyConfig(c) {
          var size = bubbleSize(c);
          var left = isLeft(c);
          container.style.left = left ? "20px" : "";
          container.style.right = left ? "" : "20px";
          wrapper.style.bottom = size + 8 + "px";
          wrapper.style.left = left ? "0" : "";
          wrapper.style.right = left ? "" : "0";
          wrapper.style.transformOrigin = left ? "bottom left" : "bottom right";

          tooltip.textContent = (c && c.tooltip_text) || "";
          tooltip.style.bottom = Math.round(size / 2 - 14) + "px";
          tooltip.style.left = left ? size + 10 + "px" : "";
          tooltip.style.right = left ? "" : size + 10 + "px";
          tooltip.style.display = tooltip.textContent && !open ? "block" : "none";
        }

        function onClick() {
          open = !open;
          if (open) {
            if (!loaded) {
              iframe.src = embedUrl;
              loaded = true;
            }
            wrapper.style.pointerEvents = "auto";
            wrapper.style.transform = "scale(1)";
            wrapper.style.opacity = "1";
            tooltip.style.display = "none";
          } else {
            wrapper.style.transform = "scale(0)";
            wrapper.style.opacity = "0";
            wrapper.style.pointerEvents = "none";
            tooltip.style.display = tooltip.textContent ? "block" : "none";
          }
        }

        var bubble;
        if (botId) {
          bubble = buildLoadingBubble();
          bubble.onclick = function () { /* no-op until config loaded */ };
          wrapper.appendChild(iframe);
          container.appendChild(wrapper);
          container.appendChild(bubble);
          container.appendChild(tooltip);
          document.body.appendChild(container);

          var configUrl = origin + "/api/widget/public-config?botId=" + encodeURIComponent(botId);
          fetch(configUrl)
            .then(function (res) { return res.ok ? res.json() : null; })
            .then(function (data) {
              var config = data || defaultConfig;
              applyConfig(config);
              var nextBubble = buildBubble(config);
              nextBubble.onclick = onClick;
              container.replaceChild(nextBubble, bubble);
            })
            .catch(function () {
              applyConfig(defaultConfig);
              var nextBubble = buildBubble(defaultConfig);
              nextBubble.onclick = onClick;
              container.replaceChild(nextBubble, bubble);
            });
        } else {
          bubble = buildBubble(defaultConfig);
          bubble.onclick = onClick;
          applyConfig(defaultConfig);
          wrapper.appendChild(iframe);
          container.appendChild(wrapper);
          container.appendChild(bubble);
          container.appendChild(tooltip);
          document.body.appendChild(container);
        }
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", run);
      } else {
        run();
      }
    } catch (e) {
      if (typeof console !== "undefined" && console.warn) {
        console.warn("AI Support Widget init failed", e);
      }
    }
  }

  init();
})();
