export interface DesktopStatus {
  version: string;
  dataDirectory: string;
  ready: boolean;
  startupError: string | null;
  language?: string;
  quickCapture?: {
    enabled: boolean;
    accelerator: string;
    registered: boolean;
    error: string;
    wayland: boolean;
    sequence: number;
  };
  update: {
    phase: string;
    automatic: boolean;
    progress: number;
    message: string;
    availableVersion?: string;
  };
}
declare global {
  interface Window {
    servusDesktop?: {
      /** The window draws its own title bar. */
      titleBar?: boolean;
      /** Colours the strip behind the system's window buttons. */
      setFrame?(theme: "dark" | "light"): Promise<void>;
      status(): Promise<DesktopStatus>;
      setLanguage?(value: string): Promise<DesktopStatus>;
      checkUpdates(): Promise<DesktopStatus>;
      installUpdate(): Promise<DesktopStatus>;
      automaticUpdates(enabled: boolean): Promise<DesktopStatus>;
      quickCapture?(value: {
        enabled: boolean;
        accelerator: string;
      }): Promise<DesktopStatus>;
      chooseFolder?(): Promise<string | null>;
      onQuickCapture?(callback: (sequence: number) => void): () => void;
      openData(): Promise<void>;
      openLogs(): Promise<void>;
      onOpenUpdates?(callback: () => void): () => void;
      onStatus(callback: (state: DesktopStatus) => void): () => void;
    };
  }
}
