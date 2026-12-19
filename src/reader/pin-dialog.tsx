import { useState } from "react";

export function PinForm({ pending, error, submit, cancel }: { pending: boolean; error?: string; submit: (pin: string) => void; cancel: () => void }) {
  // Remount when the error text changes so the field clears and autoFocus runs again.
  return <PinFields key={error ?? "ready"} pending={pending} error={error} submit={submit} cancel={cancel} />;
}

function PinFields({ pending, error, submit, cancel }: { pending: boolean; error?: string; submit: (pin: string) => void; cancel: () => void }) {
  const [pin, setPin] = useState("");
  return (
    <>
      <form
        className="pin-form"
        onSubmit={event => {
          event.preventDefault();
          if (!pending && /^[0-9]{6}$/.test(pin)) submit(pin);
        }}
      >
        <p>
          <label htmlFor="pin">输满 6 位密码后自动提交</label>
        </p>
        <div className="pin-wrap pin-enhanced">
          <input
            id="pin"
            name="pin"
            type="password"
            autoFocus
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={6}
            value={pin}
            disabled={pending}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "favorite-error" : undefined}
            onChange={event => {
              const value = event.currentTarget.value.replace(/\D/g, "");
              setPin(value);
              if (value.length === 6) submit(value);
            }}
          />
          <div className="pin-slots" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className={index < pin.length ? "filled" : index === pin.length ? "active" : undefined} />
            ))}
          </div>
        </div>
        <p id="favorite-error" className="pin-message" role="alert">
          {error}
        </p>
        {pending && (
          <p className="pin-message" role="status">
            正在验证…
          </p>
        )}
      </form>
      <button type="button" className="favorite-close" onClick={cancel}>
        取消
      </button>
    </>
  );
}
