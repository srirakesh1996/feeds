# Runo Insights Publisher — Google Docs paste and AVIF edition

This is the updated complete static publisher. The supplied Runo insight-page template, header, footer, metadata inputs, H1-based filename, and website asset-path convention are preserved. No PHP server or database is required.

## Deploy to GitHub Pages

1. Extract the ZIP and upload everything inside `Runo_Insights_Publisher_GitHub` into your publisher repository root, including `.github/workflows/deploy-pages.yml` and `.nojekyll`. Replace the existing files.
2. Commit to `main` (or open a PR and merge according to your repository's policy).
3. In Settings → Pages, choose GitHub Actions as the source.
4. In Actions, check that the deployment workflow succeeds, then open the HTTPS Pages URL. The updated workflow downloads pinned AVIF and DOCX libraries into the deployed site so the browser can load them from the same origin; CDN fallbacks are included for other static hosts.

For local testing, serve this folder with an HTTP server (for example XAMPP `htdocs` or `python -m http.server 8080`), then open the localhost URL. Do not double-click index.html (`file://`). Local hosting requires network access to the CDN fallbacks unless the dependencies are vendored as in the workflow.

## Create an insight

1. Enter the H1 and canonical URL; optionally add SEO fields, date and author.
2. Upload a featured image. Its canonical-derived AVIF filename and size appear below the field.
3. In Google Docs, select the content and copy it with Ctrl+C (Cmd+C on Mac). Click inside the Insight content editor and press Ctrl+V (Cmd+V). Alternatively use Paste from clipboard and grant permission if asked.
4. The editor retains supported rich text, headings, lists, links, tables, and embedded or accessible referenced images. Images are processed in document order. An image list below the editor shows AVIF status, sizes and controls to replace, retry or remove images. Images can also be uploaded or dragged into the editor.
5. If Google Docs supplies an inaccessible private image reference instead of bytes, the editor retains a missing-image slot. Use Replace to upload the original image into that location, or export the Google Doc as Microsoft Word (.docx) and use Import DOCX. The DOCX fallback replaces the current article after confirmation and extracts its embedded images. No image is silently discarded from a blocked slot. Ambiguous extra clipboard images are appended for manual position review.
6. Click Preview insight. A successful preview enables both download buttons. Editing the article, metadata, or images invalidates the approved preview and disables downloads until you preview again. Preview frames show the page visually and intentionally block scripts and forms; interactive production site behavior is not being tested by the preview.
7. When the preview looks correct, click Download HTML + images (ZIP). The export contains the exact approved article HTML and AVIF assets. HTML-only download does not include assets.

## Export layout

```
insight-slug.zip
├── insight-slug.html
├── README.txt
└── assets/insights/insight-slug/
    ├── insight-slug.avif
    ├── 1.avif
    └── 2.avif
```

The featured filename uses the final path segment of the canonical URL, removes a trailing .html (case-insensitive), and appends .avif. Query strings, fragments and trailing slashes are ignored. The H1-based HTML filename and asset folder are unchanged. Content images are numbered; a prefix is added if a filename would collide. All article and featured images are validated as AVIF and previewed before export. The fixed website template's own branding, icons and other static resources remain unchanged. Upload the generated HTML to the canonical page location and upload `assets/` at the website root. The publisher does not commit to the Runo website automatically.

## Image rules and browser limitations

- PNG, JPEG, WebP and AVIF are supported when the browser can decode the image; other browser-decodable images may work. Animated images become still images when re-encoded.
- New encodes use libavif WebAssembly when the browser cannot produce genuine AVIF via canvas. Output is verified using its AVIF file signature and browser decoding. The maximum image dimension is 3200 px, and individual input files must be no larger than 50 MB. Existing valid AVIF files at or below that dimension are kept without re-encoding.
- A static website cannot bypass browser cross-origin restrictions or Google authentication. Clipboard content and image availability depend on the source and browser. DOCX import or manual replacement is the reliable fallback for embedded images that cannot be copied.
- The editor keeps article data and image files in the current browser tab until downloaded. Refreshing or closing the tab loses the unsaved work. Rich formatting is normalized to safe web markup; exact Google Docs pagination, fonts, and complex document layout are not reproduced.
- Pinned libraries: @jsquash/avif 2.1.1, wasm-feature-detect 1.8.0, mammoth 1.9.0. GitHub Actions installs these on deployment. CDN fallback requires internet connectivity. No automatic publishing or server-side image proxy is included.

## Verification performed

Chromium browser tests with synthetic rich clipboard HTML and genuine AVIF fixtures passed: heading/list-compatible HTML and table handling, embedded image recovery, featured-image handling, AVIF validation, ZIP generation and integrity, collision-safe filenames, preview gating after edits, missing-image detection, and manual replacement. The browser test did not access live Google Docs or external CSS/JS; the sandbox has no CDN or npm connectivity, so live WASM encoding, DOCX library execution and GitHub deployment could not be exercised here. Test those in the deployed HTTPS publisher with a sample Google Doc and PNG/JPEG before using it for production articles.
