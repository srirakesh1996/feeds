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
Upload all files, including .github and .nojekyll, to the publisher repo. GitHub Actions workflow installs the pinned AVIF and DOCX dependencies and deploys to GitHub Pages. Use HTTPS or localhost, not file://. For local Windows XAMPP, extract the directory into htdocs and open http://localhost/Runo_Insights_Publisher_Article_Manager/ . AVIF encoding may require the existing CDN fallback if local vendor dependencies are missing.

## Article export
Paste content or import DOCX, upload featured image, add optional quick summary and SEO fields, then preview and download. Main title is H1; article headings are H2 with inline heading styles removed. Featured AVIF name comes from canonical URL final segment, content images are numbered. HTML filename comes from H1; images are grouped in assets/<canonical-slug>/ at the ZIP root. Merge assets/ into the website root and upload the HTML to its intended page location. Protected Google Docs images may require replacement or DOCX import.

## Clipboard images and Google Docs ZIP import
Ctrl+V uses the event clipboard and, when Docs markup or image references are present without binary files, attempts a higher-fidelity clipboard read. Allow clipboard permission in Chrome/Edge if prompted. Paste from clipboard requests the rich formats explicitly. Neither method can retrieve image bytes the source/browser never supplies or bypass protected image URLs. When no images were supplied, the status explains the fallback.

For a whole Google Doc with images: File → Download → Web Page (.html, zipped), then click Import Google Docs ZIP. The bundled JSZip reader extracts the HTML and matches relative image paths to files in the ZIP at their original positions. All imported images go through the existing AVIF converter; missing or unsupported images are shown for replacement and block export. Alternatively use Import DOCX. Imports replace the current article after confirmation, not the SEO fields. No backend required.

## Article manager (IndexedDB)
- The library appears above the existing editor. Fill the fields and paste/import content; autosave runs about 850 ms after the last completed edit or conversion. **Save article** saves immediately, including incomplete drafts. Wait for **Saved locally** before closing the tab.
- Saved drafts include metadata, cleaned article HTML, featured AVIF, numbered inline AVIF images, and retry data for unavailable images. The browser stores actual Blob/File data in IndexedDB; temporary image URLs are recreated when an article is opened.
- Edit, Preview, Duplicate and Delete are available per article. Preview validates the article and makes it Ready. Editing a reviewed article makes it a Draft until it is previewed again. Opening a saved article does not automatically download it.
- ZIP in a ready article row, Download selected ZIP, and Download all ready regenerate exports from saved data and a fresh common header/footer snapshot. The editor's own Download buttons use its latest preview snapshot. Drafts are excluded. If a selected item becomes a draft, has invalid images, or has a duplicate export path/canonical, the combined export fails with an explanation instead of silently dropping articles. The combined ZIP contains HTML at its root and all images under assets/<canonical-slug>/; README.txt maps files to canonical URLs. Review new template changes on staging before publishing a bulk export.
- Backup all creates a separate portable ZIP with backup.json and binary image data for all saved articles (including drafts). Restore backup adds copies as new drafts, never overwrites existing articles, and requires new preview before export. The backup is not a public website export. Keep backup ZIPs private.
- Storage is local to this browser profile and origin (protocol, host, port). Use the same deployed URL/profile each time. Other devices and team members do not automatically share articles. Private browsing, site-data removal, browser storage pressure or a changed deployment origin can remove/hide data. Use backups regularly. On save, the browser may be asked for persistent storage; it can decline. No fixed database capacity is guaranteed. Large combined exports/backups are limited to 600 MB of images/output; browser storage or memory may impose lower limits.
- Concurrent changes to the same article are detected on save by revision checks; use one editing tab when possible. If a save fails, the editor retains the unsaved content and warns before navigation. Do not close it until saved or otherwise copied.

## Upgrade from the Clipboard Fix version
Upload index.html, publisher.js, article-store.js, articles.css and the existing vendor/ and deployment files to the same deployed publisher location. **Keep your own latest header.html and footer.html if you customized them after the last ZIP** (including the 30% scroll demo modal). The included templates are unchanged from the supplied Clipboard Fix ZIP. No existing published articles are automatically imported; create/import them in the editor or restore a compatible backup. No backend or database server setup is necessary.

## Verification notes
JavaScript syntax, referenced files, template boundaries and ZIP integrity checked. Browser navigation in the build environment was blocked by administrator policy, so live IndexedDB persistence, clipboard access, browser downloads, real AVIF encoding and end-to-end preview/export remain to be smoke-tested on the deployed site. Recommended checks: save an article with an image; reload and reopen it; preview and export; create a second article and export both; back up and restore the library; verify the restored copy has its images and can be previewed. Test the published article on staging.

## Multi-user download fix
The generated file now has a visible direct download link that remains available if automatic browser downloading is blocked. Previewing does not require successful IndexedDB saving. Each writer can create and download their own articles. IndexedDB does not synchronize across devices. For manual handoff, use Backup all → send the backup securely → Restore backup on the recipient's browser → Preview → ZIP. The separately supplied PHP Team package provides shared server storage with authenticated accounts. Keep your actual latest header/footer when deploying.

## Canonical image folders and complete SEO tags
Example canonical: https://runo.ai/blog/whatsapp-and-calling-in-one-crm-in-india-2026.html. ZIP contains the H1-based HTML filename and `assets/whatsapp-and-calling-in-one-crm-in-india-2026/` with its matching featured AVIF and numbered content AVIFs. Place the exported `assets/` folder beside the article at its public URL directory (for example `/blog/assets/` when the canonical URL is `/blog/article`). Image URLs in generated HTML are relative, e.g. `assets/whatsapp-and-calling-in-one-crm-in-india-2026/1.avif`; Open Graph, Twitter and schema image URLs are absolute. Single and bulk exports use the same layout. The article HTML filename is still H1-based. If it differs from the canonical filename, ensure deployment routing maps the intended canonical URL.
All exports generate exactly one title, meta description, OG title/description, Twitter title/description, canonical, charset, X-UA-Compatible and viewport. Meta title falls back to H1; blank meta description falls back to quick summary or article text (shortened to 160 characters). For image-only content enter a description. Existing template SEO tags are replaced, avoiding duplicates. Keep your own current header and footer when upgrading.
