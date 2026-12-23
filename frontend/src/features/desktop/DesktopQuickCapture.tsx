import { useEffect, useRef, useState } from "react";
import { t } from "../../shared/i18n";
import { errorMessage } from "../../shared/api/client";
import { Select } from "../../shared/ui/Select";
import { SettingRow, SwitchRow } from "../../shared/ui/SettingRow";
import type { DesktopStatus } from "./bridge";
import "./desktop.css";

export function useDesktopQuickCapture(onCapture: () => void) {
  const callback = useRef(onCapture);
  callback.current = onCapture;
  useEffect(() => {
    const bridge = window.servusDesktop;
    if (!bridge?.onQuickCapture) return;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem("servus.quick-capture.last") || 0);
    } catch {
      /* Storage can be unavailable. */
    }
    let observer: MutationObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let animation = 0;
    let disposed = false;
    const capture = (sequence: number) => {
      if (disposed || !Number.isFinite(sequence) || sequence <= last) return;
      last = sequence;
      try {
        sessionStorage.setItem("servus.quick-capture.last", String(sequence));
      } catch {
        /* Navigation still works without persistence. */
      }
      callback.current();
      observer?.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(animation);
      const focus = () => {
        if (document.querySelector("dialog[open]")) return false;
        const input = document.querySelector<HTMLTextAreaElement>(
          "textarea[data-chat-composer]",
        );
        if (!input || input.disabled) return false;
        input.focus();
        if (document.activeElement !== input) return false;
        observer?.disconnect();
        clearTimeout(timer);
        return true;
      };
      // Wait for the modal's focus restoration and React's lazy page commit.
      const scheduleFocus = () => {
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() => {
          animation = requestAnimationFrame(() => {
            if (!disposed) focus();
          });
        });
      };
      observer = new MutationObserver(scheduleFocus);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled"],
      });
      scheduleFocus();
      timer = setTimeout(() => {
        observer?.disconnect();
        cancelAnimationFrame(animation);
      }, 5000);
    };
    const unsubscribe = bridge.onQuickCapture(capture);
    void bridge
      .status()
      .then((status) => capture(status.quickCapture?.sequence || 0))
      .catch(() => {});
    return () => {
      disposed = true;
      unsubscribe();
      observer?.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(animation);
    };
  }, []);
}

export function DesktopQuickCaptureSettings() {
  const bridge = window.servusDesktop;
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!bridge?.quickCapture) return;
    void bridge
      .status()
      .then(setStatus)
      .catch((cause) => setError(errorMessage(cause)));
    return bridge.onStatus(setStatus);
  }, [bridge]);
  const options = status?.quickCapture;
  if (!bridge?.quickCapture || !options) return null;
  async function save(
    patch: Partial<
      Pick<
        NonNullable<DesktopStatus["quickCapture"]>,
        "enabled" | "accelerator"
      >
    >,
  ) {
    setBusy(true);
    setError("");
    try {
      setStatus(
        await bridge!.quickCapture!({
          enabled: options!.enabled,
          accelerator: options!.accelerator,
          ...patch,
        }),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SwitchRow
        title={t("Open Servus with a shortcut")}
        text={t("Works from any program while Servus is running.")}
        checked={options.enabled}
        disabled={busy}
        onChange={(enabled) => void save({ enabled })}
      />
      {options.enabled && (
        <SettingRow
          title={t("Shortcut")}
          text={
            options.registered && options.wayland
              ? t("Your Linux desktop may ask you to approve it.")
              : undefined
          }
        >
          <Select
            aria-label={t("Shortcut")}
            value={options.accelerator}
            disabled={busy}
            onValueChange={(accelerator) => void save({ accelerator })}
          >
            <option value="CommandOrControl+Alt+Space">
              Ctrl + Alt + Space
            </option>
            <option value="CommandOrControl+Shift+S">Ctrl + Shift + S</option>
            <option value="CommandOrControl+Alt+J">Ctrl + Alt + J</option>
          </Select>
        </SettingRow>
      )}
      {(error || options.error) && (
        <p className="error-inline" role="alert">
          {error ||
            t(
              "Another program already uses this shortcut. Choose a different one.",
            )}
        </p>
      )}
    </>
  );
}
