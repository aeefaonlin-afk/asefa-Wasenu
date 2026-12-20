import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

export interface Hall1to80PdfOptions {
  brandName: string;
  branchName: string;
  playerUrl: string;
  pages?: number;
  accentHex?: string;
}

function parseHexRgb(hex?: string): [number, number, number] {
  const cleaned = (hex || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return [0, 168, 89];
}

function sanitizeFilenameSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'nexaplay';
}

export async function downloadHall1to80Pdf(options: Hall1to80PdfOptions): Promise<string> {
  const rawBrand = (options.brandName || 'NexaPlayKeno').trim();
  const compactBrand = rawBrand.toLowerCase().replace(/[^a-z0-9]/g, '');
  const brand = (
    compactBrand === 'nexaplay' || compactBrand === 'nexaplaykeno'
      ? 'NexaPlayKeno'
      : rawBrand
  ).slice(0, 32) || 'NexaPlayKeno';
  const branch = (options.branchName || 'Main Hall').trim().slice(0, 40) || 'Main Hall';
  const totalPages = Math.max(1, Math.min(25, Math.round(options.pages ?? 1)));
  const [accentR, accentG, accentB] = parseHexRgb(options.accentHex);

  const qrDataUrl = await QRCode.toDataURL(options.playerUrl, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#06281F',
      light: '#FFFFFF',
    },
  });

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const margin = 8;
  const gap = 6;
  const slipW = (pageW - margin * 2 - gap) / 2; // 94mm
  const slipH = (pageH - margin * 2 - gap) / 2; // 137.5mm

  const slots = [
    { col: 0, row: 0 },
    { col: 1, row: 0 },
    { col: 0, row: 1 },
    { col: 1, row: 1 },
  ];

  let slipCounter = 1;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    if (pageIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    // Subtle cut guides between the 4 slips
    doc.setDrawColor(190, 200, 210);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(pageW / 2, margin - 2, pageW / 2, pageH - margin + 2);
    doc.line(margin - 2, pageH / 2, pageW - margin + 2, pageH / 2);
    doc.setLineDashPattern([], 0);

    for (const slot of slots) {
      const x = margin + slot.col * (slipW + gap);
      const y = margin + slot.row * (slipH + gap);

      // Outer slip card
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(30, 41, 59);
      doc.setLineWidth(0.45);
      doc.roundedRect(x, y, slipW, slipH, 2.5, 2.5, 'FD');

      // Dark header band
      doc.setFillColor(8, 22, 34);
      doc.roundedRect(x, y, slipW, 18, 2.5, 2.5, 'F');
      doc.rect(x, y + 14, slipW, 4, 'F');

      // Top accent stripe
      doc.setFillColor(accentR, accentG, accentB);
      doc.rect(x, y, slipW, 1.8, 'F');

      // Brand Name & Branch inside Header
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(brand.toUpperCase(), x + 4, y + 8.5, { maxWidth: slipW - 30 });

      doc.setTextColor(212, 175, 55);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(`${branch}  ·  1–80 KENO`, x + 4, y + 14.2, { maxWidth: slipW - 30 });

      // Slip badge top right of header
      doc.setFillColor(accentR, accentG, accentB);
      doc.roundedRect(x + slipW - 22, y + 4.5, 18, 8.5, 1.5, 1.5, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(`#${String(slipCounter).padStart(2, '0')}`, x + slipW - 13, y + 10.1, {
        align: 'center',
      });

      // QR + Instructions strip
      const infoTop = y + 21;
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('1–80 OFFICIAL PICK SLIP', x + 4, infoTop + 4);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text('Circle 1–10 numbers & hand to cashier.', x + 4, infoTop + 9.2);
      doc.text('Or scan QR code to play on your phone.', x + 4, infoTop + 13.6);

      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(x + 4, infoTop + 16.5, slipW - 34, 7.5, 1.2, 1.2, 'FD');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text('TICKET: 1–10 SPOTS   |   LIVE TV 1–80', x + 6, infoTop + 21.5);

      // Crisp Scannable QR Code on white frame
      const qrSize = 23;
      const qrX = x + slipW - qrSize - 4;
      const qrY = infoTop + 0.5;
      doc.setDrawColor(accentR, accentG, accentB);
      doc.setLineWidth(0.45);
      doc.roundedRect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2, 1.5, 1.5, 'S');
      doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

      // 1–80 Grid (10 columns x 8 rows)
      const gridLeft = x + 4;
      const gridTop = y + 48.5;
      const cols = 10;
      const rows = 8;
      const cellGap = 1.15;
      const gridWidth = slipW - 8;
      const cellW = (gridWidth - cellGap * (cols - 1)) / cols;
      const cellH = 7.6;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const num = r * cols + c + 1;
          const cx = gridLeft + c * (cellW + cellGap);
          const cy = gridTop + r * (cellH + cellGap);

          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(0.28);
          doc.roundedRect(cx, cy, cellW, cellH, 1.1, 1.1, 'FD');

          doc.setTextColor(15, 23, 42);
          doc.text(String(num).padStart(2, '0'), cx + cellW / 2, cy + 5.15, {
            align: 'center',
          });
        }
      }

      // Cash-counter Name + Stake footer
      const footerTop = y + slipH - 13.5;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(x + 4, footerTop - 2.5, x + slipW - 4, footerTop - 2.5);

      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('Name:', x + 4, footerTop + 3.2);
      doc.line(x + 14, footerTop + 3.5, x + 56, footerTop + 3.5);

      doc.text('ETB:', x + 59, footerTop + 3.2);
      doc.line(x + 67, footerTop + 3.5, x + slipW - 4, footerTop + 3.5);

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.text(`${brand} · ${branch}`, x + 4, y + slipH - 3.2);
      doc.text('Scan QR or Hand to Cashier', x + slipW - 4, y + slipH - 3.2, {
        align: 'right',
      });

      slipCounter += 1;
    }
  }

  const fileName = `${sanitizeFilenameSlug(brand)}-${sanitizeFilenameSlug(branch)}-1-80-tickets.pdf`;
  const pdfBlob = doc.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);

  return fileName;
}
