export function LoadingStatus({ offline, pulse = false }: { offline: boolean; pulse?: boolean }) {
  const showRings = pulse && !offline;
  return (
    <p className="loading" role="status">
      {showRings && <span className="loader" aria-hidden="true" />}
      <span className={showRings ? "visually-hidden" : undefined}>{offline ? "当前离线，联网后自动重试。" : "正在加载…"}</span>
    </p>
  );
}
