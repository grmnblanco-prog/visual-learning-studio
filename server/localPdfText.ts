import { PDFParse } from 'pdf-parse';

/** Extract embedded text from a PDF buffer (scanned/image-only PDFs may return little text). */
export async function extractPdfTextFromBase64(base64Data: string): Promise<string> {
  const pure = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const data = new Uint8Array(Buffer.from(pure, 'base64'));
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return (result?.text || '').replace(/\s+/g, ' ').trim();
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}
