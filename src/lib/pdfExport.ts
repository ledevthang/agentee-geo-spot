import html2canvas from 'html2canvas-pro';
import jsPDF from 'jspdf';
import { computePdfPageSlices, type PdfKeepBlock } from './pdfPagination';

export async function exportElementToPdf(params: {
  element: HTMLElement;
  filename: string;
  brandLabel: string;
  onProgress?: (step: string, percent: number) => void;
}): Promise<{ pages: number }> {
  const { element, filename, brandLabel, onProgress } = params;
  onProgress?.('Đang chuẩn bị nội dung...', 0.03);

  const containerRect = element.getBoundingClientRect();
  const totalCssHeight = element.scrollHeight;
  const totalCssWidth = element.scrollWidth;

  if (totalCssHeight <= 0 || totalCssWidth <= 0) {
    throw new Error('Nội dung báo cáo chưa sẵn sàng để xuất PDF.');
  }

  // Collect bounding boxes before canvas capture so tables/sections never split mid-row
  const keepElements = element.querySelectorAll(
    'header, h2, svg, tr, .print-avoid-break, [data-pdf-keep]',
  );
  const keepBlocks: PdfKeepBlock[] = [];
  keepElements.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const top = rect.top - containerRect.top;
    const bottom = rect.bottom - containerRect.top;
    if (bottom > top) {
      keepBlocks.push({ top, bottom });
    }
  });

  const breakBeforeOffsets: number[] = [];
  element.querySelectorAll('.print-break-before, [data-pdf-break-before]').forEach((el) => {
    const rect = el.getBoundingClientRect();
    const offset = rect.top - containerRect.top;
    if (offset > 0) {
      breakBeforeOffsets.push(offset);
    }
  });

  onProgress?.('Đang render báo cáo...', 0.12);
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
  });
  onProgress?.('Đang chia trang PDF...', 0.6);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // jsPDF's built-in fonts cannot render Vietnamese diacritics or CJK glyphs.
  const labels = {
    vi: ['Báo cáo đánh giá GEO', 'Trang'],
    en: ['GEO Audit', 'Page'],
    ja: ['GEO 評価レポート', 'ページ'],
    ko: ['GEO 평가 보고서', '페이지'],
    zh: ['GEO 评估报告', '页'],
  };
  const [title, page] = labels[element.lang as keyof typeof labels] ?? labels.vi;
  const runningLine = (left: string, right: string, baseline: number) => {
    const line = document.createElement('canvas');
    line.width = Math.round((pageWidthMm - 2 * marginX) * 12);
    line.height = 56;
    const ctx = line.getContext('2d')!;
    ctx.font = '32px sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText(left, 0, 40, line.width * 0.65);
    ctx.textAlign = 'right';
    ctx.fillText(right, line.width, 40, line.width * 0.33);
    pdf.addImage(line, 'PNG', marginX, baseline - 40 / 12, line.width / 12, line.height / 12);
  };

  const pageWidthMm = pdf.internal.pageSize.getWidth(); // 210
  const pageHeightMm = pdf.internal.pageSize.getHeight(); // 297
  const marginX = 9;
  const marginTopPage1 = 9;
  const marginTopRunning = 14;
  const marginBottom = 12;
  const contentWidthMm = pageWidthMm - marginX * 2;
  const contentHeightMm = pageHeightMm - marginTopRunning - marginBottom;

  const mmPerCssPx = contentWidthMm / totalCssWidth;
  const maxPageCssHeight = contentHeightMm / mmPerCssPx;
  const canvasScaleY = canvas.height / totalCssHeight;

  const slices = computePdfPageSlices({
    totalHeight: totalCssHeight,
    maxPageHeight: maxPageCssHeight,
    keepBlocks,
    breakBeforeOffsets,
  });

  const totalPages = Math.max(1, slices.length);
  onProgress?.(`Đang tạo ${totalPages} trang...`, 0.65);

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    if (i > 0) {
      pdf.addPage();
    }
    onProgress?.(`Đang tạo trang ${i + 1}/${totalPages}...`, 0.65 + (0.3 * (i + 1)) / totalPages);

    const srcY = Math.max(0, Math.floor(slice.startY * canvasScaleY));
    const srcEnd = Math.min(canvas.height, Math.ceil(slice.endY * canvasScaleY));
    const srcHeight = Math.max(1, srcEnd - srcY);

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = srcHeight;
    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(canvas, 0, srcY, canvas.width, srcHeight, 0, 0, canvas.width, srcHeight);
    }

    // Running executive top header on pages 2..N
    const topY = i === 0 ? marginTopPage1 : marginTopRunning;
    if (i > 0) {
      runningLine(`Agentee GEOSpot · ${title}`, brandLabel, 7.5);
      pdf.setDrawColor(226, 232, 240);
      pdf.setLineWidth(0.25);
      pdf.line(marginX, 9.5, pageWidthMm - marginX, 9.5);
    }

    const sliceHeightMm = (srcHeight / canvas.width) * contentWidthMm;
    const imgData = sliceCanvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', marginX, topY, contentWidthMm, sliceHeightMm, undefined, 'FAST');

    // Clean footer rule + page numbering
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.25);
    pdf.line(marginX, pageHeightMm - 9.5, pageWidthMm - marginX, pageHeightMm - 9.5);
    runningLine(
      `Agentee GEOSpot · ${brandLabel}`,
      `${page} ${i + 1} / ${totalPages}`,
      pageHeightMm - 5.2,
    );
  }

  pdf.save(filename);
  onProgress?.('Đang lưu file...', 1);
  return { pages: totalPages };
}
