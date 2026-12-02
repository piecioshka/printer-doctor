// Generates assets/test-page.pdf (one A4 page) with rsvg-convert. Run once and commit the result.
const { execFileSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const svgPath = path.join(root, "tmp", "test-page.svg");
const pdfPath = path.join(root, "assets", "test-page.pdf");

// A4 in points: 595 x 842.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="595pt" height="842pt" viewBox="0 0 595 842">
  <rect width="595" height="842" fill="#ffffff"/>
  <text x="297.5" y="380" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="32" fill="#000000">Printer Doctor test page</text>
  <text x="297.5" y="425" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="16" fill="#000000">If you can read this, printing works.</text>
</svg>
`;

mkdirSync(path.dirname(svgPath), { recursive: true });
mkdirSync(path.dirname(pdfPath), { recursive: true });
writeFileSync(svgPath, svg);
execFileSync("rsvg-convert", ["-f", "pdf", "-o", pdfPath, svgPath]);
