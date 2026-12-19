export function Spinner({ label }: { label?: string }) {
  return (
    <>
      <span className="reader-spinner" aria-hidden="true" />
      {label && <span className="visually-hidden">{label}</span>}
    </>
  );
}

export function LoadingStatus({ offline, pulse = false }: { offline: boolean; pulse?: boolean }) {
  return (
    <p className="loading" role="status">
      {offline ? (
        "当前离线，联网后自动重试。"
      ) : (
        <>
          {pulse ? <span className="loader" aria-hidden="true" /> : <Spinner />}
          <span className="visually-hidden">正在加载…</span>
        </>
      )}
    </p>
  );
}
