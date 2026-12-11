declare const __FOLIO_VERSION__: string;

export const FOLIO_VERSION: string =
  typeof __FOLIO_VERSION__ === "string" && __FOLIO_VERSION__.trim()
    ? __FOLIO_VERSION__.trim()
    : "0.11.0";

export const FOLIO_VERSION_TAG = `v${FOLIO_VERSION}`;
