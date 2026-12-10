# Runo Insights Publisher — modular website templates

## Files
- `index.html`: publisher UI, article layout, paste/DOCX handling, AVIF conversion, SEO and ZIP generation.
- `header.html`: opening document, head/CSS dependencies, tracking, preloader, demo/thank-you modals, navigation and language selector. Ends immediately before the article.
- `footer.html`: footer markup, common scripts, language and cookie consent code; closes body/html.

Both template files are loaded fresh on every Preview insight action. Preview and download use the same fetched snapshot. Missing/invalid templates block export. Generated HTML contains the actual header/footer, not includes or fetch requests. Existing published pages are not automatically changed.

## Updating templates
Edit header.html or footer.html in the publisher repo and deploy. Keep the opening/closing boundaries: header opens html/head/body, footer contains the footer and closing body/html. Do not paste an entire article or its structured data into either. Keep linked website CSS/JS paths correct; those files are served by runo.ai and are not bundled in this publisher. Article layout stays in index.html. Preview again after updating. The reference's article-specific structured data is removed and generated anew. The original reference's shared form IDs and tracking code are preserved.

## Preview
Preview intentionally does not execute production JavaScript or submit forms, run analytics or trigger live chat. It loads website CSS from runo.ai, hides loading overlays, and generates a static table of contents and reading time. Exported HTML retains production scripts. Test interactive behavior on the actual website or staging. If CSS is unreachable, visual preview will be incomplete.

## Deploy
Upload all files, including .github and .nojekyll, to the publisher repo. GitHub Actions workflow installs the pinned AVIF and DOCX dependencies and deploys to GitHub Pages. Use HTTPS or localhost, not file://. For local Windows XAMPP, extract the directory into htdocs and open http://localhost/Runo_Insights_Publisher_Clipboard_Fix/ . AVIF encoding may require the existing CDN fallback if local vendor dependencies are missing.

## Article export
Paste content or import DOCX, upload featured image, add optional quick summary and SEO fields, then preview and download. Main title is H1; article headings are H2 with inline heading styles removed. Featured AVIF name comes from canonical URL final segment, content images are numbered. HTML filename comes from H1; images remain in assets/insights/<H1-slug>/. Upload images at the website root and the HTML to its intended page location. Protected Google Docs images may require replacement or DOCX import.

## Clipboard images and Google Docs ZIP import
Ctrl+V uses the event clipboard and, when Docs markup or image references are present without binary files, attempts a higher-fidelity clipboard read. Allow clipboard permission in Chrome/Edge if prompted. Paste from clipboard requests the rich formats explicitly. Neither method can retrieve image bytes the source/browser never supplies or bypass protected image URLs. When no images were supplied, the status explains the fallback.

For a whole Google Doc with images: File → Download → Web Page (.html, zipped), then click Import Google Docs ZIP. The bundled JSZip reader extracts the HTML and matches relative image paths to files in the ZIP at their original positions. All imported images go through the existing AVIF converter; missing or unsupported images are shown for replacement and block export. Alternatively use Import DOCX. Imports replace the current article after confirmation, not the SEO fields. No backend required.
