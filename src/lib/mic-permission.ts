let didAutoPrompt = false;

export async function getMicrophonePermissionState(): Promise<"granted" | "denied" | "prompt" | "unknown"> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return "unknown";
  try {
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    return status.state;
  } catch {
    return "unknown";
  }
}

export async function autoPromptMicrophoneIfNeeded(): Promise<void> {
  if (didAutoPrompt) return;
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
  const state = await getMicrophonePermissionState();
  if (state !== "prompt") return;
  didAutoPrompt = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
  } catch {
    // User dismissed or browser blocked automatic prompt; button tap will retry.
  }
}
