// Shared by the Worker router, HTML discovery links and the settings page.
export const publicCollections = [
  { scope: "wordbook", label: "生词本", path: "/api/public/wordbook" },
  { scope: "highlights", label: "划线", path: "/api/public/highlights" },
  { scope: "favorites", label: "收藏", path: "/api/public/favorites" },
] as const;
