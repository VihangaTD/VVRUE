# VVRUE brand files

Put the original VVRUE logo files here, then fill in the matching entries
(path, width, height) in `lib/brand.ts` → `BRAND_LOGOS`. Until an entry is
filled in, the site shows the brand name typeset in its display face and
neutral placeholder icons. Don't redraw or approximate the logo.

| File                           | Use                                                                                              | Format             |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------ |
| `vvrue-logo.svg`               | Primary horizontal logo, dark artwork for light backgrounds (header, checkout, admin login form) | SVG                |
| `vvrue-logo-light.svg`         | Primary logo, light artwork for dark backgrounds (footer, admin sidebar, admin login panel)      | SVG                |
| `vvrue-mark.svg`               | Compact symbol, dark (collapsed admin sidebar, small spaces)                                     | SVG                |
| `vvrue-mark-light.svg`         | Compact symbol, light                                                                            | SVG                |
| `favicon.svg`                  | Browser tab icon (square, works at 16 px)                                                        | SVG                |
| `apple-touch-icon.png`         | iOS home screen                                                                                  | PNG 180 × 180      |
| `icon-192.png`, `icon-512.png` | Installed-app (PWA) icons                                                                        | PNG, square        |
| `og-image.png`                 | Default social sharing image                                                                     | PNG/JPG 1200 × 630 |
| `vvrue-logo-email.png`         | Email header logo, dark artwork (email apps don't show SVG)                                      | PNG, ~480 px wide  |

The header and footer logo can also be uploaded in Admin → Settings → Store
(logo and favicon), which takes precedence on the storefront.
