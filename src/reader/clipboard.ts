export async function copyText(text: string, target?: HTMLElement): Promise<boolean> {
  if (!text) return false;
  const previous = document.activeElement;
  const container = document.querySelector("dialog[open]") || document.body;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!container.isConnected || (target && !target.isConnected)) return false;
    const field = target ? null : document.createElement("textarea");
    if (field) {
      field.value = text;
      field.readOnly = true;
      field.className = "visually-hidden";
      container.appendChild(field);
    }
    let copied = false;
    try {
      if (target) {
        const selection = window.getSelection();
        if (!selection) return false;
        target.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
      } else if (field) {
        field.focus({ preventScroll: true });
        field.select();
      }
      copied = document.execCommand("copy");
      return copied;
    } catch {
      return false;
    } finally {
      if (field) field.remove();
      if (target && copied) window.getSelection()?.removeAllRanges();
      if ((!target || copied) && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
  }
}
