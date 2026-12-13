type ArticleDockProps = {
  favorite: boolean;
  pending: boolean;
  hasOriginal: boolean;
  showOriginal: boolean;
  back: () => void;
  related: () => void;
  toggleOriginal: () => void;
  toggleFavorite: () => void;
  share: () => void;
};

export function ArticleDock({ favorite, pending, hasOriginal, showOriginal, back, related, toggleOriginal, toggleFavorite, share }: ArticleDockProps) {
  const originalLabel = showOriginal ? "显示翻译" : "显示原文";
  const favoriteLabel = favorite ? "取消收藏" : "收藏";

  return (
    <nav className="article-dock" aria-label="文章导航">
      <button className="article-dock-back" type="button" aria-label="返回" title="返回" onClick={back}>
        <svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 12H6" />
          <path d="M11.5 6.5L6 12l5.5 5.5" />
        </svg>
      </button>
      <button className="article-dock-related" type="button" aria-label="相关文章" aria-haspopup="dialog" title="相关文章" onClick={related}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="5.5" cy="7" r="1" fill="currentColor" stroke="none" />
          <path d="M9.5 7h9.5" />
          <circle cx="5.5" cy="12" r="1" fill="currentColor" stroke="none" />
          <path d="M9.5 12h9.5" />
          <circle cx="5.5" cy="17" r="1" fill="currentColor" stroke="none" />
          <path d="M9.5 17h6.5" />
        </svg>
      </button>
      {hasOriginal && (
        <button className="article-dock-original" type="button" aria-label={originalLabel} title={originalLabel} aria-pressed={showOriginal} onClick={toggleOriginal}>
          <span>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 6.5h9" />
              <path d="M8.5 4.5v2" />
              <path d="M11.2 6.5c-.7 3.2-2.7 5.7-6.2 7.2" />
              <path d="M6.4 9.2c1 1.8 2.6 3.3 4.6 4.3" />
              <path d="M13.8 19.5l3.2-8.5 3.2 8.5" />
              <path d="M14.9 16.8h4.2" />
            </svg>
          </span>
        </button>
      )}
      <button className="article-dock-favorite" type="button" aria-label={favoriteLabel} title={favoriteLabel} aria-pressed={favorite} disabled={pending} onClick={toggleFavorite}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6.5 4.5h11a1 1 0 0 1 1 1v14.5l-6.5-4.3-6.5 4.3V5.5a1 1 0 0 1 1-1z" />
        </svg>
      </button>
      <button type="button" aria-label="分享" title="分享" onClick={share}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 14.5V4.5" />
          <path d="M8.5 8L12 4.5 15.5 8" />
          <path d="M5.5 12.5v5.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-5.5" />
        </svg>
      </button>
    </nav>
  );
}
