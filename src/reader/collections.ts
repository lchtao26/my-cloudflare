// Shared by the Worker router, link issuer and the settings page.
export const collections = [
  { scope: "wordbook", label: "生词本", path: "/api/collections/wordbook" },
  { scope: "highlights", label: "划线", path: "/api/collections/highlights" },
  { scope: "favorites", label: "收藏", path: "/api/collections/favorites" },
] as const;
