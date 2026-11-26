import fs from 'fs';
import path from 'path';

// The PDFs' font: Noto Sans (SIL Open Font License, assets/fonts/OFL.txt). PDF's
// built-in Helvetica has no Twi letters (ɛ, ɔ, Ɛ, Ɔ), so names like "Ɔkɔmfo"
// printed wrongly. pdfkit embeds only the letters a document uses. Same folder
// from src/ and dist/. If the files are missing, Helvetica keeps PDFs working.
const DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const has = (f: string) => fs.existsSync(path.join(DIR, f));
const ok = has('NotoSans-Regular.ttf') && has('NotoSans-Bold.ttf');

export const BODY = ok ? 'Body' : 'Helvetica';
export const BOLD = ok ? 'Body-Bold' : 'Helvetica-Bold';

/** Registers the font with a new document; call once right after creating it. */
export function useFonts(doc: PDFKit.PDFDocument): void {
  if (!ok) return;
  doc.registerFont(BODY, path.join(DIR, 'NotoSans-Regular.ttf'));
  doc.registerFont(BOLD, path.join(DIR, 'NotoSans-Bold.ttf'));
  doc.font(BODY);
}
