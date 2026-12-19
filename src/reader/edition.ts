import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import { readerPrefix } from "./paths.ts";

// The edition belongs to this document. Switching editions loads a new document.
export const editionPrefix = createIsomorphicFn()
  .server(() => readerPrefix(getRequestUrl().pathname))
  .client(() => readerPrefix(window.location.pathname));
