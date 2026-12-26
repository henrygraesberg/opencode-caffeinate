(function () {
  "use strict";

  const copyButtons = document.querySelectorAll("[data-copy]");
  const status = document.querySelector("[data-copy-status]");
  const resetTimers = new WeakMap();
  let statusTimer;

  function announce(message) {
    if (!status) return;
    status.textContent = message;
    window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(function () {
      status.textContent = "";
    }, 4000);
  }

  function clearStatus() {
    if (!status) return;
    window.clearTimeout(statusTimer);
    status.textContent = "";
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) throw new Error("Copy command was rejected");
  }

  function selectCommand(button) {
    const code = button.closest(".install-option")?.querySelector("pre code");
    if (!code) return;
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function resetCopyButton(button) {
    const timer = resetTimers.get(button);
    if (timer) window.clearTimeout(timer);
    resetTimers.delete(button);
    const label = button.querySelector(".copy-label");
    const name = button.dataset.copyName || "command";
    delete button.dataset.copied;
    button.setAttribute("aria-label", "Copy " + name);
    if (label) label.textContent = "Copy";
  }

  copyButtons.forEach(function (button) {
    button.addEventListener("click", async function () {
      const existingTimer = resetTimers.get(button);
      if (existingTimer) window.clearTimeout(existingTimer);
      resetTimers.delete(button);

      const label = button.querySelector(".copy-label");
      const name = button.dataset.copyName || "command";

      try {
        await copyText(button.dataset.copy);
        button.dataset.copied = "true";
        button.setAttribute("aria-label", "Copied " + name);
        if (label) label.textContent = "Copied";
        announce(name + " copied to clipboard.");
      } catch (error) {
        delete button.dataset.copied;
        button.setAttribute("aria-label", "Copy " + name + " failed");
        if (label) label.textContent = "Copy failed";
        selectCommand(button);
        announce("Could not copy. The command is selected so you can copy it manually.");
      }

      resetTimers.set(
        button,
        window.setTimeout(function () {
          resetTimers.delete(button);
          delete button.dataset.copied;
          button.setAttribute("aria-label", "Copy " + (button.dataset.copyName || "command"));
          if (label) label.textContent = "Copy";
        }, 2000),
      );
    });
  });

  const installSection = document.querySelector("[data-install]");
  if (!installSection) return;

  const osSelect = installSection.querySelector("#install-os");
  const methodSelect = installSection.querySelector("#install-method");
  const controls = installSection.querySelector("[data-install-controls]");
  const methodLabel = installSection.querySelector("[data-install-method]");
  const metaLabel = installSection.querySelector("[data-install-meta]");
  const codeElement = installSection.querySelector("[data-install-code]");
  const copyButton = installSection.querySelector(".copy-button");
  if (!osSelect || !methodSelect || !methodLabel || !metaLabel || !codeElement || !copyButton) return;

  const methods = {
    npx: {
      label: "npx",
      meta: function () {
        return "recommended, requires Node.js";
      },
      command: "npx --yes github:henrygraesberg/opencode-caffeinate",
      copyName: "npx install command",
    },
    powershell: {
      label: "PowerShell",
      meta: function () {
        return "uses PowerShell and tar";
      },
      command:
        "Invoke-RestMethod https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.ps1 | Invoke-Expression",
      copyName: "PowerShell install command",
    },
    curl: {
      label: "curl",
      meta: function (os) {
        return os === "windows" ? "requires Git Bash or WSL" : "requires curl and tar";
      },
      command:
        "curl -fsSL https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.sh | sh",
      copyName: "curl install command",
    },
  };

  const methodsByOS = {
    macos: ["npx", "curl"],
    linux: ["npx", "curl"],
    windows: ["npx", "powershell", "curl"],
  };

  function detectOS() {
    const platform = (
      (navigator.userAgentData && navigator.userAgentData.platform) ||
      navigator.platform ||
      ""
    ).toLowerCase();
    const userAgent = (navigator.userAgent || "").toLowerCase();
    const source = platform + " " + userAgent;
    if (source.includes("win")) return "windows";
    if (source.includes("mac") || source.includes("iphone") || source.includes("ipad")) return "macos";
    if (source.includes("linux") || source.includes("x11") || source.includes("cros")) return "linux";
    return null;
  }

  function updateCommand() {
    const os = osSelect.value;
    const method = methods[methodSelect.value] || methods.npx;
    methodLabel.textContent = method.label;
    metaLabel.textContent = method.meta(os);
    codeElement.textContent = method.command;
    copyButton.dataset.copy = method.command;
    copyButton.dataset.copyName = method.copyName;
    resetCopyButton(copyButton);
    clearStatus();
  }

  function updateMethodOptions(preferredMethod) {
    const os = osSelect.value;
    const available = methodsByOS[os] || methodsByOS.macos;
    const current = preferredMethod || methodSelect.value;
    methodSelect.replaceChildren();
    available.forEach(function (id) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = methods[id].label;
      methodSelect.appendChild(option);
    });
    methodSelect.value = available.includes(current) ? current : "npx";
    updateCommand();
  }

  const detectedOS = detectOS();
  if (detectedOS) osSelect.value = detectedOS;
  osSelect.addEventListener("change", function () {
    updateMethodOptions();
  });
  methodSelect.addEventListener("change", updateCommand);
  updateMethodOptions("npx");
  if (controls) controls.hidden = false;
})();
