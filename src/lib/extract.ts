/** Client-side text extraction keeps heavy parsing off the free-tier Worker CPU budget. */

export const DOC_ACCEPT = '.pdf,.docx,.txt,.md';
export const DOC_MAX_BYTES = 10 * 1024 * 1024;

export async function extractText(file: File, onProgress?: (msg: string) => void): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'txt' || ext === 'md') return (await file.text()).trim();
  if (ext === 'pdf') return extractPdf(file, onProgress);
  if (ext === 'docx') return extractDocx(file);
  throw new Error('Unsupported file type. Use PDF, DOCX, TXT or MD.');
}

async function extractPdf(file: File, onProgress?: (msg: string) => void) {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress?.(`Reading page ${i} of ${doc.numPages}…`);
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof item.str === 'string') text += item.str + (item.hasEOL ? '\n' : ' ');
    }
    pages.push(text.replace(/[ \t]+/g, ' ').trim());
  }
  await task.destroy();
  return pages.map((p, i) => `[Page ${i + 1}]\n${p}`).join('\n\n').trim();
}

async function extractDocx(file: File) {
  const mod: any = await import('mammoth/mammoth.browser.min.js');
  const mammoth = mod.default ?? mod ?? (globalThis as any).mammoth;
  const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return String(r.value ?? '').trim();
}
