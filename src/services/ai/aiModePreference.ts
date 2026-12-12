export type AiProviderMode = 'cloud' | 'local';

const STORAGE_KEY = 'vls.aiProviderMode';
const HEADER = 'X-VLS-AI-Mode';

export interface AiModeStatus {
  mode: AiProviderMode;
  defaultMode: AiProviderMode;
  cloud: { configured: boolean; label: string };
  local: {
    configured: boolean;
    textReady?: boolean;
    ttsReady?: boolean;
    imageReady?: boolean;
    textUrl: string;
    textModel: string;
    ttsUrl: string;
    imageUrl: string;
    label: string;
  };
  message: string;
}

export function getAiProviderMode(): AiProviderMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'local' || raw === 'cloud') return raw;
  } catch {
    // private mode / unavailable
  }
  return 'cloud';
}

export function setAiProviderMode(mode: AiProviderMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('vls-ai-mode', { detail: mode }));
}

export function aiModeHeaders(): Record<string, string> {
  return { [HEADER]: getAiProviderMode() };
}

export async function fetchAiProviderStatus(): Promise<AiModeStatus> {
  const res = await fetch('/api/ai/provider-status', {
    headers: aiModeHeaders(),
    cache: 'no-store',
  });
  const payload = (await res.json()) as { data?: AiModeStatus; error?: string };
  if (!res.ok || !payload.data) {
    throw new Error(payload.error || 'No se pudo consultar el modo de IA.');
  }
  return payload.data;
}
