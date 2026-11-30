import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

export interface PdfGenerationResult {
  blob: Blob;
  file: File;
  url: string;
}

/**
 * Generates an A4 PDF from a DOM element using html2canvas and jsPDF.
 */
export async function generateReceiptPdf(
  element: HTMLElement,
  filename: string,
): Promise<PdfGenerationResult> {
  // Ensure the target element is visible and has white background
  const target = (element.querySelector('.receipt') as HTMLElement) || element;

  const canvas = await html2canvas(target, {
    scale: 2, // High resolution for crisp text
    useCORS: true,
    logging: false,
    backgroundColor: '#ffffff',
    onclone: (clonedDoc) => {
      // Find the cloned element to ensure optimal print/export styles
      const clonedTarget = (clonedDoc.querySelector('.receipt') as HTMLElement) || clonedDoc.body;
      if (clonedTarget) {
        clonedTarget.style.maxWidth = '750px';
        clonedTarget.style.margin = '0 auto';
        clonedTarget.style.boxShadow = 'none';
        clonedTarget.style.borderRadius = '0';
      }
    },
  });

  // JPEG keeps the file small for WhatsApp (a PNG page is several MB); the page has a white background.
  const imgData = canvas.toDataURL('image/jpeg', 0.9);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 12; // 12mm left/right
  const marginY = 12; // 12mm top/bottom
  const printableWidth = pageWidth - marginX * 2; // 186mm
  const imgHeight = (canvas.height * printableWidth) / canvas.width;
  const printableHeight = pageHeight - marginY * 2; // 273mm

  if (imgHeight <= printableHeight) {
    // Fits on a single A4 page
    pdf.addImage(imgData, 'JPEG', marginX, marginY, printableWidth, imgHeight);
  } else {
    // Multi-page export if content is long
    let heightLeft = imgHeight;
    let positionY = marginY;

    pdf.addImage(imgData, 'JPEG', marginX, positionY, printableWidth, imgHeight);
    heightLeft -= printableHeight;

    while (heightLeft > 0) {
      positionY -= printableHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'JPEG', marginX, positionY, printableWidth, imgHeight);
      heightLeft -= printableHeight;
    }
  }

  const cleanFilename = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], cleanFilename, { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  return { blob, file, url };
}

/**
 * Directly downloads the PDF receipt in browser.
 */
export async function downloadReceiptPdf(
  element: HTMLElement,
  filename: string,
): Promise<File> {
  const { blob, file } = await generateReceiptPdf(element, filename);
  const downloadUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 15000);
  return file;
}
