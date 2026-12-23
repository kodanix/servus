import { LoaderCircle, Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { VoicesDialog } from "./VoicesDialog";
import { readAloud, stopReading, useReading } from "./reader";
import type { SpeakingStatus } from "./state";

/** Reads a reply aloud. The first time it offers to get the voices. */
export function ReadAloudButton({ id, text }: { id: string; text: string }) {
  const reading = useReading();
  const mine = reading?.id === id ? reading : null;
  const [offering, setOffering] = useState(false);
  // Leaving the chat ends the reading that was started in it.
  useEffect(() => () => stopReading(id), [id]);
  async function start() {
    const status = await api<SpeakingStatus>("/speaking/status").catch(
      () => null,
    );
    if (status && !status.ready) setOffering(true);
    else void readAloud(id, text);
  }
  const active = mine && mine.state !== "failed";
  const label = active ? t("Stop reading") : t("Read aloud");
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        title={label}
        aria-pressed={!!active}
        onClick={() => (active ? stopReading() : void start())}
      >
        {mine?.state === "preparing" ? (
          <LoaderCircle size={15} className="spin" />
        ) : active ? (
          <Square size={14} fill="currentColor" />
        ) : (
          <Volume2 size={16} />
        )}
      </button>
      {mine?.state === "failed" && (
        <span className="error-inline" role="alert">
          {mine.error}
        </span>
      )}
      {offering && (
        <VoicesDialog
          onClose={() => setOffering(false)}
          onReady={() => {
            setOffering(false);
            void readAloud(id, text);
          }}
        />
      )}
    </>
  );
}
