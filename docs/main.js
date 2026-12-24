(function () {
  "use strict";

  const copyButtons = document.querySelectorAll("[data-copy]");
  const status = document.querySelector("[data-copy-status]");
  let statusTimer;

  function announce(message) {
    if (!status) return;
    status.textContent = message;
    window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(function () {
      status.textContent = "";
    }, 4000);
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

  copyButtons.forEach(function (button) {
    const label = button.querySelector(".copy-label");
    const name = button.dataset.copyName || "command";
    const defaultLabel = label ? label.textContent : "Copy";
    let resetTimer;

    button.addEventListener("click", async function () {
      window.clearTimeout(resetTimer);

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

      resetTimer = window.setTimeout(function () {
        delete button.dataset.copied;
        button.setAttribute("aria-label", "Copy " + name);
        if (label) label.textContent = defaultLabel;
      }, 2000);
    });
  });
})();
