/**
 * Alt text for a product photo: the editor's alt when given, otherwise a
 * useful description ("Box Tee in Washed Black, back view") instead of nothing.
 */
export function productImageAlt(
  image: { alt: string | null | undefined; color?: string | null; type?: string | null },
  productName: string,
) {
  const alt = image.alt?.trim();
  if (alt) return alt;
  const view =
    image.type === "BACK"
      ? ", back view"
      : image.type === "DETAIL"
        ? ", detail"
        : image.type === "LIFESTYLE"
          ? ", worn"
          : "";
  return `${productName}${image.color ? ` in ${image.color}` : ""}${view}`;
}
