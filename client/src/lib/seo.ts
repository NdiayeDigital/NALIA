export type PageMetadata = {
  title: string;
  description: string;
  noindex?: boolean;
};

export const SEO_KEYWORDS =
  "salon de coiffure, réservation coiffure, rendez-vous coiffure, gestion de salon, coiffure Sénégal";

function upsertMeta(
  attribute: "name" | "property",
  key: string,
  content: string
) {
  let element = document.head.querySelector<HTMLMetaElement>(
    `meta[${attribute}="${key}"]`
  );
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

export function setPageMetadata({
  title,
  description,
  noindex = false,
}: PageMetadata) {
  document.title = title;
  upsertMeta("name", "description", description);
  upsertMeta("name", "keywords", SEO_KEYWORDS);
  upsertMeta(
    "name",
    "robots",
    noindex ? "noindex, nofollow, noarchive" : "index, follow"
  );
  upsertMeta("property", "og:type", "website");
  upsertMeta("property", "og:site_name", "NALIA");
  upsertMeta("property", "og:locale", "fr_SN");
  upsertMeta("property", "og:title", title);
  upsertMeta("property", "og:description", description);
  upsertMeta("name", "twitter:card", "summary_large_image");
  upsertMeta("name", "twitter:title", title);
  upsertMeta("name", "twitter:description", description);
}
