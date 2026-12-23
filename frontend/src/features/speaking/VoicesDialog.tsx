import { useEffect, useRef } from "react";
import { t } from "../../shared/i18n";
import { Modal } from "../../shared/ui/Modal";
import { VoiceSetup } from "./VoiceSetup";
import { useSpeakingStatus } from "./state";

export function VoicesDialog({
  onClose,
  onReady,
}: {
  onClose: () => void;
  onReady: () => void;
}) {
  const { data } = useSpeakingStatus();
  const done = useRef(onReady);
  done.current = onReady;
  useEffect(() => {
    if (data?.ready) done.current();
  }, [data?.ready]);
  return (
    <Modal title={t("Let Servus read to you")} onClose={onClose}>
      <p>
        {t(
          "Ten natural voices for 31 languages. They run on this computer, so nothing you listen to leaves it.",
        )}
      </p>
      <VoiceSetup />
    </Modal>
  );
}
