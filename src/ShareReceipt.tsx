import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Share2,
} from 'lucide-react';
import { inr } from './engine/schedule';
import { fmtDate } from './ui';
import type { CompanySettings } from './db';
import type { FullGroupData } from './data';
import { memberDue, modeLabel, monthDates, type PayMode } from './engine/collections';
import { downloadReceiptPdf, generateReceiptPdf } from './pdf';
import { DEFAULT_COUNTRY_CODE, toWhatsAppNumber } from './countryCodes';

/** The company's WhatsApp number from Settings, as 91XXXXXXXXXX, or '' when not set. */
type WaCompany = { whatsappNumber?: string; whatsappCountryCode?: string } | null | undefined;
/** Country code from Settings (default +91), used for member phones typed without one. */
export const companyCountryCode = (company?: WaCompany) => company?.whatsappCountryCode || DEFAULT_COUNTRY_CODE;
export const companyWhatsApp = (company?: WaCompany) => toWhatsAppNumber(company?.whatsappNumber, companyCountryCode(company));
/** The number with its country code, for showing on buttons. */
export const companyWhatsAppLabel = (company?: WaCompany) => {
  const full = companyWhatsApp(company); // works for "9080162671" and an older "919080162671"
  if (!full) return '';
  const code = companyCountryCode(company);
  return full.startsWith(code) ? `+${code} ${full.slice(code.length)}` : `+${full}`;
};
/** Phones and tablets open the WhatsApp app; computers go straight to the chat in WhatsApp Web. */
const isPhone = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/**
 * Link that opens a WhatsApp chat with the message filled in.
 * Computers (browser and desktop app): web.whatsapp.com/send opens the chat directly, without the
 * "Share on WhatsApp" page that wa.me shows first. Phones: wa.me opens the WhatsApp app.
 * Without a number, WhatsApp lets the user pick the chat.
 */
export const waLink = (number: string, text: string) => {
  const t = encodeURIComponent(text);
  if (isPhone()) return number ? `https://wa.me/${number}?text=${t}` : `https://wa.me/?text=${t}`;
  return number ? `https://web.whatsapp.com/send?phone=${number}&text=${t}` : `https://web.whatsapp.com/send?text=${t}`;
};

export interface ShareReceiptData {
  company: CompanySettings;
  data: FullGroupData;
  member?: { name: string; ticketNo?: number; phone?: string; email?: string } | null;
  month: number;
  payments: {
    amount: number;
    lateFee: number;
    receiptNo: string;
    paidOn: string;
    mode: string | PayMode;
    reference?: string;
    note?: string;
  }[];
  balance: number;
}

export function formatShareText({
  company,
  data,
  member,
  month,
  payments,
  balance,
}: ShareReceiptData): string {
  const dates = monthDates(data.group.startDate, month);
  const won = data.members.find((m) => m.ticketNo === member?.ticketNo)?.wonMonth;
  const monthDue = memberDue(data.rows[month - 1], { wonMonth: won, penaltyPerMonth: data.group.penaltyPerMonth });
  const isMerged = payments.length > 1;
  const totalAmount = payments.reduce((acc, p) => acc + p.amount, 0);
  const totalLateFee = payments.reduce((acc, p) => acc + p.lateFee, 0);
  const grandTotal = totalAmount + totalLateFee;
  const receiptNumbers = payments.map((p) => p.receiptNo).join(', ');

  const lines: string[] = [
    `🧾 *PAYMENT RECEIPT* · ${company.name || 'Nila Chit'}`,
    company.phone ? `📞 Phone: ${company.phone}` : '',
    company.address ? `📍 ${company.address}` : '',
    '────────────────────────',
    `*Receipt No:* ${receiptNumbers}`,
    `*Member:* ${member?.name ?? 'Member'} ${member?.ticketNo ? `(Ticket #${member.ticketNo})` : ''}`,
    `*Group:* ${data.group.name}`,
    `*Month:* Month ${month} (${dates.label})`,
    `*Instalment Due:* ${inr(monthDue)}`,
    '────────────────────────',
  ].filter(Boolean);

  if (isMerged) {
    lines.push(`*Payment Breakdown (${payments.length} split payments):*`);
    payments.forEach((p, idx) => {
      lines.push(
        `${idx + 1}. ${fmtDate(p.paidOn)}: ${inr(p.amount)} [${p.receiptNo}] · ${modeLabel(p.mode)}${p.reference ? ` (${p.reference})` : ''}`,
      );
    });
    lines.push('────────────────────────');
  } else if (payments[0]) {
    const p = payments[0];
    lines.push(`*Paid on:* ${fmtDate(p.paidOn)}`);
    lines.push(`*Payment mode:* ${modeLabel(p.mode)}${p.reference ? ` (Ref: ${p.reference})` : ''}`);
    if (p.note) lines.push(`*Note:* ${p.note}`);
  }

  lines.push(`*Amount Received:* ${inr(totalAmount)}`);
  if (totalLateFee > 0) {
    lines.push(`*Late fee:* ${inr(totalLateFee)}`);
  }
  lines.push(`*Total Paid:* ${inr(grandTotal)}`);
  lines.push(`*Month Balance:* ${balance > 0 ? inr(balance) : '₹0 (Paid in full ✓)'}`);
  lines.push('────────────────────────');
  lines.push('Thank you for your payment!');

  return lines.join('\n');
}

/** Formats an Indian or international phone number for WhatsApp */
/** Full WhatsApp number for a phone; numbers without a country code get `countryCode` (default +91). */
export function formatWhatsAppNumber(phone?: string, countryCode: string = DEFAULT_COUNTRY_CODE): string {
  return toWhatsAppNumber(phone, countryCode);
}

/** Formats a phone number for SMS */
export function formatSmsNumber(phone?: string): string {
  if (!phone) return '';
  return phone.replace(/\D/g, '');
}

export function getReceiptFileName(shareData: ShareReceiptData): string {
  const safeMember = (shareData.member?.name || 'Member').replace(/[^a-zA-Z0-9_-]/g, '_');
  const receiptPart =
    shareData.payments.length === 1
      ? shareData.payments[0].receiptNo
      : `Month-${shareData.month}-Merged`;
  return `Receipt-${receiptPart}-${safeMember}.pdf`;
}

declare global {
  interface Window {
    nilaDesktop?: { saveReceipt: (fileName: string, bytes: Uint8Array) => Promise<string> };
  }
}

/**
 * Sends the receipt PDF and the message to WhatsApp.
 * - Phones and browsers that can share files (Chrome / Edge on Windows, Android, iPhone): the share sheet
 *   sends the PDF with the message in one go; the person picks WhatsApp and the chat.
 * - Nila Chit desktop app: the PDF is saved in Downloads › Nila Chit receipts and shown in File Explorer,
 *   and the WhatsApp chat opens with the message typed; drag the PDF into the chat.
 * - Other browsers: the PDF is downloaded and the chat opens with the message.
 * Returns what happened, for a short status line.
 */
export async function shareReceiptOnWhatsApp(file: File, number: string, text: string): Promise<'shared' | 'cancelled' | 'saved' | 'downloaded'> {
  if (!window.nilaDesktop && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, title: file.name });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
      // share sheet not available after all: fall back below
    }
  }
  if (window.nilaDesktop) {
    await window.nilaDesktop.saveReceipt(file.name, new Uint8Array(await file.arrayBuffer()));
    window.open(waLink(number, text), '_blank');
    return 'saved';
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  window.open(waLink(number, text), '_blank');
  return 'downloaded';
}

export function ShareReceiptMenu({
  shareData,
  receiptElementRef,
}: {
  shareData: ShareReceiptData;
  receiptElementRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const text = formatShareText(shareData);
  const member = shareData.member;
  const phone = member?.phone || '';
  const email = member?.email || '';
  const fileName = getReceiptFileName(shareData);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const t = document.createElement('textarea');
        t.value = text;
        document.body.appendChild(t);
        t.select();
        document.execCommand('copy');
        document.body.removeChild(t);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  /**
   * Generates PDF and shares natively if Web Share API with files is supported.
   * If not supported, downloads the PDF and opens WhatsApp.
   */
  const handleSharePdf = async (customWhatsAppNumber?: string) => {
    const el = receiptElementRef?.current;
    // Member's number, else the company number from Settings, else WhatsApp asks which chat.
    const targetNumber = customWhatsAppNumber ?? (phone ? formatWhatsAppNumber(phone, companyCountryCode(shareData.company)) : companyWhatsApp(shareData.company));
    if (!el) {
      window.open(waLink(targetNumber, text), '_blank');
      return;
    }
    setIsGenerating(true);
    setPdfStatus('Making the PDF…');
    try {
      const { file } = await generateReceiptPdf(el, fileName);
      const how = await shareReceiptOnWhatsApp(file, targetNumber, text);
      setOpen(false);
      setPdfStatus(
        how === 'shared' ? 'Sent to the share sheet with the message.'
        : how === 'cancelled' ? null
        : how === 'saved' ? 'PDF saved in Downloads › Nila Chit receipts (shown in File Explorer). Drag it into the WhatsApp chat, then send.'
        : 'PDF downloaded. Drag it into the WhatsApp chat (or 📎 → Document), then send.',
      );
      if (how !== 'cancelled') setTimeout(() => setPdfStatus(null), how === 'shared' ? 3000 : 9000);
    } catch {
      setPdfStatus('The PDF could not be made. Opening WhatsApp with the message only.');
      window.open(waLink(targetNumber, text), '_blank');
      setTimeout(() => setPdfStatus(null), 5000);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPdfOnly = async () => {
    const el = receiptElementRef?.current;
    if (!el) return;
    setIsGenerating(true);
    setPdfStatus('Generating PDF…');
    try {
      await downloadReceiptPdf(el, fileName);
      setPdfStatus('Downloaded PDF!');
      setTimeout(() => setPdfStatus(null), 2500);
      setOpen(false);
    } catch {
      setPdfStatus('Error generating PDF');
      setTimeout(() => setPdfStatus(null), 3000);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleWhatsAppChat = (number: string) => {
    window.open(waLink(number, text), '_blank');
  };

  const handleEmail = () => {
    const subject = `Payment Receipt - ${shareData.data.group.name} - Month ${shareData.month} - ${member?.name ?? ''}`;
    const url = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    window.location.href = url;
  };

  const handleSms = () => {
    const num = formatSmsNumber(phone);
    const url = num ? `sms:${num}?body=${encodeURIComponent(text)}` : `sms:?body=${encodeURIComponent(text)}`;
    window.location.href = url;
  };

  const memberWhatsAppNumber = phone ? formatWhatsAppNumber(phone, companyCountryCode(shareData.company)) : '';
  const adminNumber = companyWhatsApp(shareData.company);
  const adminLabel = companyWhatsAppLabel(shareData.company);

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="btn btn-utility"
        onClick={() => setOpen(!open)}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        title="Share receipt via WhatsApp, PDF, Email, SMS or Copy"
      >
        <Share2 size={16} aria-hidden />
        <span>Share receipt</span>
      </button>

      {open && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 100 }}
            onClick={() => setOpen(false)}
          />
          <div
            style={{
              position: 'absolute',
              bottom: '100%',
              left: 0,
              marginBottom: 8,
              background: 'var(--canvas, #fff)',
              border: '1px solid var(--hairline, #e5e7eb)',
              borderRadius: 'var(--r-md, 12px)',
              boxShadow: 'var(--shadow-lg, 0 10px 25px -5px rgba(0,0,0,0.15))',
              zIndex: 101,
              minWidth: 280,
              maxWidth: '92vw',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <div style={{ padding: '6px 10px', fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
              Share receipt · {member?.name || 'Member'}
            </div>

            {/* Primary Action: Share PDF File */}
            <button
              type="button"
              className="btn btn-utility"
              disabled={isGenerating}
              onClick={() => handleSharePdf(memberWhatsAppNumber || adminNumber)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                justifyContent: 'flex-start',
                textAlign: 'left',
                border: 'none',
                background: 'rgba(34, 197, 94, 0.1)',
                padding: '9px 10px',
                color: '#15803d',
                fontWeight: 600,
                borderRadius: 8,
              }}
              title="Send the PDF receipt and the message on WhatsApp"
            >
              {isGenerating ? (
                <Loader2 size={18} className="spin" color="#15803d" aria-hidden />
              ) : (
                <FileText size={18} color="#15803d" aria-hidden />
              )}
              <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
                <span>WhatsApp with PDF</span>
                <span style={{ fontSize: 11, fontWeight: 400, color: '#166534' }}>
                  {memberWhatsAppNumber ? `To ${member?.name ?? 'member'} · ` : ''}PDF receipt and message together
                </span>
              </div>
            </button>

            {/* Download PDF directly */}
            {receiptElementRef && (
              <button
                type="button"
                className="btn btn-utility"
                disabled={isGenerating}
                onClick={handleDownloadPdfOnly}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  width: '100%',
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  border: 'none',
                  background: 'transparent',
                  padding: '8px 10px',
                  fontWeight: 500,
                }}
              >
                <Download size={17} color="#2563eb" aria-hidden />
                <span>Download PDF receipt</span>
              </button>
            )}

            <div style={{ height: 1, background: 'var(--hairline-soft, #e5e7eb)', margin: '4px 0' }} />

            {/* WhatsApp to Member (if member phone exists) */}
            {memberWhatsAppNumber && (
              <button
                type="button"
                className="btn btn-utility"
                disabled={isGenerating}
                onClick={() => {
                  handleWhatsAppChat(memberWhatsAppNumber);
                  setOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  width: '100%',
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  border: 'none',
                  background: 'transparent',
                  padding: '8px 10px',
                  color: '#15803d',
                  fontWeight: 500,
                }}
              >
                <MessageCircle size={17} color="#22c55e" aria-hidden />
                <span>WhatsApp message only {phone ? `(${phone})` : ''}</span>
              </button>
            )}

            {/* Company WhatsApp (number from Settings) */}
            {adminNumber ? (
            <button
              type="button"
              className="btn btn-utility"
              disabled={isGenerating}
              onClick={() => {
                handleWhatsAppChat(adminNumber);
                setOpen(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                justifyContent: 'flex-start',
                textAlign: 'left',
                border: 'none',
                background: 'transparent',
                padding: '8px 10px',
                color: '#15803d',
                fontWeight: 500,
              }}
              title={`Open WhatsApp chat with the company number ${adminLabel}`}
            >
              <MessageCircle size={17} color="#16a34a" aria-hidden />
              <span>WhatsApp Admin ({adminLabel})</span>
            </button>
            ) : (
              <div className="muted small" style={{ padding: '6px 10px' }}>
                {phone ? 'No company WhatsApp number set.' : 'This member has no phone number, and no company WhatsApp number is set.'} Add one in Settings.
              </div>
            )}

            {/* Email */}
            <button
              type="button"
              className="btn btn-utility"
              onClick={() => {
                handleEmail();
                setOpen(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                justifyContent: 'flex-start',
                textAlign: 'left',
                border: 'none',
                background: 'transparent',
                padding: '8px 10px',
                color: '#1e40af',
                fontWeight: 500,
              }}
            >
              <Mail size={17} color="#3b82f6" aria-hidden />
              <span>Email {email ? `(${email})` : ''}</span>
            </button>

            {/* SMS */}
            <button
              type="button"
              className="btn btn-utility"
              onClick={() => {
                handleSms();
                setOpen(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                justifyContent: 'flex-start',
                textAlign: 'left',
                border: 'none',
                background: 'transparent',
                padding: '8px 10px',
                color: '#9333ea',
                fontWeight: 500,
              }}
            >
              <MessageSquare size={17} color="#a855f7" aria-hidden />
              <span>SMS {phone ? `(${phone})` : ''}</span>
            </button>

            <div style={{ height: 1, background: 'var(--hairline-soft, #e5e7eb)', margin: '4px 0' }} />

            {/* Copy text */}
            <button
              type="button"
              className="btn btn-utility"
              onClick={handleCopy}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                justifyContent: 'flex-start',
                textAlign: 'left',
                border: 'none',
                background: copied ? '#dcfce7' : 'transparent',
                color: copied ? '#15803d' : 'inherit',
                padding: '8px 10px',
                fontWeight: 500,
              }}
            >
              {copied ? <Check size={17} color="#15803d" aria-hidden /> : <Copy size={17} aria-hidden />}
              <span>{copied ? 'Copied to clipboard!' : 'Copy receipt text'}</span>
            </button>
          </div>
        </>
      )}

      {pdfStatus && (
        <div
          style={{
            position: 'absolute',
            bottom: '100%',
            left: 0,
            marginBottom: 6,
            background: '#1f2937',
            color: '#fff',
            fontSize: 12,
            padding: '6px 10px',
            borderRadius: 6,
            width: 'max-content',
            maxWidth: 340,
            lineHeight: 1.4,
            zIndex: 105,
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {pdfStatus}
        </div>
      )}
    </div>
  );
}
