export function LoadingStatus({ offline }: { offline: boolean }) {
  return (
    <p className="loading" role="status">
      {offline ? "当前离线，联网后自动重试。" : "正在加载…"}
    </p>
  );
}
