const DEFAULT_CAPTURE = Object.freeze({
  enabled: false,
  accelerator: "CommandOrControl+Alt+Space",
});
const SHORTCUTS = new Set([
  "CommandOrControl+Alt+Space",
  "CommandOrControl+Shift+S",
  "CommandOrControl+Alt+J",
]);

function captureSettings(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    typeof value.enabled !== "boolean" ||
    !SHORTCUTS.has(value.accelerator) ||
    Object.keys(value).some((key) => !["enabled", "accelerator"].includes(key))
  ) {
    throw new Error(
      "Choose a supported quick capture shortcut and whether it is enabled.",
    );
  }
  return { enabled: value.enabled, accelerator: value.accelerator };
}

class QuickCapture {
  constructor({ shortcuts, preferences, openChat, publish, wayland = false }) {
    this.shortcuts = shortcuts;
    this.preferences = preferences;
    this.openChat = openChat;
    this.publish = publish;
    this.wayland = wayland;
    this.registered = null;
    this.error = "";
    this.sequence = 0;
    this.pending = Promise.resolve();
    this.closed = false;
  }
  status() {
    return {
      ...this.preferences.value.quickCapture,
      registered: !!this.registered,
      error: this.error,
      wayland: this.wayland,
      sequence: this.sequence,
    };
  }
  activate() {
    if (this.closed) return;
    this.sequence = Math.max(this.sequence + 1, Date.now());
    this.openChat(this.sequence);
  }
  register(accelerator) {
    try {
      return this.shortcuts.register(accelerator, () => {
        if (
          this.registered === accelerator &&
          this.preferences.value.quickCapture.enabled
        )
          this.activate();
      });
    } catch {
      return false;
    }
  }
  restore() {
    const options = this.preferences.value.quickCapture;
    if (options.enabled) {
      if (this.register(options.accelerator))
        this.registered = options.accelerator;
      else
        this.error =
          "This shortcut is unavailable. Another app may use it; choose another shortcut in Settings.";
    }
    this.publish();
  }
  configure(value) {
    const next = captureSettings(value);
    const operation = this.pending
      .catch(() => {})
      .then(async () => {
        if (this.closed) throw new Error("Servus is closing.");
        const previous = this.registered;
        const changed = next.enabled && next.accelerator !== previous;
        if (changed && !this.register(next.accelerator))
          throw new Error(
            "This shortcut is unavailable. Another app may use it; choose another shortcut.",
          );
        try {
          await this.preferences.setQuickCapture(next);
        } catch (error) {
          if (changed) this.shortcuts.unregister(next.accelerator);
          throw error;
        }
        if (this.closed) {
          if (changed) this.shortcuts.unregister(next.accelerator);
          throw new Error("Servus is closing.");
        }
        if (previous && (!next.enabled || next.accelerator !== previous))
          this.shortcuts.unregister(previous);
        this.registered = next.enabled ? next.accelerator : null;
        this.error = "";
        this.publish();
        return this.status();
      });
    this.pending = operation;
    return operation;
  }
  close() {
    this.closed = true;
    if (this.registered) this.shortcuts.unregister(this.registered);
    this.registered = null;
  }
}
module.exports = { QuickCapture, captureSettings, DEFAULT_CAPTURE };
