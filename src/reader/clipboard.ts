export async function copyText(text: string, input?: HTMLInputElement): Promise<boolean> {
  if (!text) return false;
  const previous = document.activeElement;
  const container = document.querySelector("dialog[open]") || document.body;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!container.isConnected || (input && !input.isConnected)) return false;
    const field = input || document.createElement("textarea");
    if (!input) {
      field.value = text;
      field.readOnly = true;
      field.className = "visually-hidden";
      container.appendChild(field);
    }
    let copied = false;
    try {
      field.focus({ preventScroll: true });
      field.select();
      copied = document.execCommand("copy");
      return copied;
    } catch {
      return false;
    } finally {
      if (!input) field.remove();
      if ((!input || copied) && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
  }
}
