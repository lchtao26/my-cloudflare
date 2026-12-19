export const PIN_FIELD =
  '<p><label for="pin">请输入 6 位密码</label></p><div class="pin-wrap"><input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" pattern="[0-9]{6}" minlength="6" maxlength="6" required /><div class="pin-slots" aria-hidden="true"><span class="active"></span><span></span><span></span><span></span><span></span><span></span></div></div>';

export function pinFormScript(formId: "favorite-form" | "auth-form"): string {
  const onInput = formId === "auth-form" ? "if(!submitted&&!(e&&e.isComposing)&&/^[0-9]{6}$/.test(pin.value)){submitted=true;form.submit()}" : "";
  return `(function(){var form=document.getElementById('${formId}');var pin=document.getElementById('pin');if(!pin)return;var slots=pin.nextElementSibling.children;var submitted=false;function mark(){var active=Math.min(pin.selectionStart||0,5);for(var i=0;i<slots.length;i++){slots[i].classList.toggle('active',i===active);slots[i].classList.toggle('filled',i<pin.value.length)}}function check(e){mark();${onInput}}pin.addEventListener('focus',mark);pin.addEventListener('click',mark);pin.addEventListener('keyup',mark);pin.addEventListener('select',mark);pin.addEventListener('input',check);pin.addEventListener('change',check);pin.addEventListener('compositionend',check);mark();pin.parentElement.classList.add('pin-enhanced')})();`;
}
