const paths = {
  highlight: "M3 20h18M5 15l1-4L16 1l5 5L11 16l-4 1-2-2Zm9-12 5 5",
  check: "M5 12l4.5 4.5L19 7",
  copy: "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-1-1.75V5a2 2 0 0 1 2-2h9.25A2 2 0 0 1 16 4",
  external: "M5 19 19 5M6 5h13v13",
  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5",
  explain: "M7 4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-5 3v-3.2A4 4 0 0 1 3 14V8a4 4 0 0 1 4-4ZM7.5 9h9m-9 4H13",
  all: "M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z",
  reading: "M12 6C9 4 5.5 4 2 4.5v14C5.5 18 9 18 12 20c3-2 6.5-2 10-1.5v-14C18.5 4 15 4 12 6Zm0 0v14",
  favorites: "M6.5 3.5h11a1 1 0 0 1 1 1v16L12 16l-6.5 4.5v-16a1 1 0 0 1 1-1z",
  user: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM15 9.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-9.4 9.4a7 7 0 0 1 12.8 0",
  close: "M6 6l12 12M6 18 18 6",
  next: "m9 5 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  languages: "M2 5h12M8 2v3m4 0C11 10 7 14 2.5 16M5 8c1 2.7 3.4 5.1 6 6.5M12 21l4.9-12h.2L22 21m-8.4-4h6.8",
  related: "M9 6h12M9 12h12M9 18h8M3 6h1M3 12h1M3 18h1",
  share: "M12 15V2.5m-4.5 4.6L12 2.5l4.5 4.6M5 11H4v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9h-1",
};

export function ReaderIcon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
