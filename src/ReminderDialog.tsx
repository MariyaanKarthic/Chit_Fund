import { useState } from 'react';
import { Check, Copy, MessageCircle, MessageSquare, Sparkles } from 'lucide-react';
import Modal from './Modal';
import { inr } from './engine/schedule';
import { fmtDate } from './ui';
import type { CompanySettings, Member } from './db';
import type { FullGroupData } from './data';
import { api } from './data/api';
import { companyCountryCode, companyWhatsApp, companyWhatsAppLabel, formatSmsNumber, waLink } from './ShareReceipt';
import CountryCodeSelect from './CountryCodeSelect';
import { splitWhatsAppNumber, toWhatsAppNumber } from './countryCodes';

export type ReminderLanguage = 'both' | 'ta' | 'en';

export function buildReminderMessage({
  lang,
  company,
  member,
  groupName,
  month,
  monthDue,
  paid,
  balance,
  totalOutstanding,
  dueDate,
}: {
  lang: ReminderLanguage;
  company: CompanySettings;
  member: Member;
  groupName: string;
  month: number;
  monthDue: number;
  paid: number;
  balance: number;
  totalOutstanding: number;
  dueDate: string;
}): string {
  const isPaidInFull = balance <= 0 && paid > 0;
  const isPartial = paid > 0 && balance > 0;
  const comp = company.name || 'Nila Chit';
  const phoneLineEn = company.phone ? `📞 Contact: ${company.phone}` : '';
  const phoneLineTa = company.phone ? `📞 தொடர்புக்கு: ${company.phone}` : '';
  const ticketStr = member.ticketNo ? `(Ticket #${member.ticketNo})` : '';
  const ticketStrTa = member.ticketNo ? `(டிக்கெட் எண்: ${member.ticketNo})` : '';
  const formattedDueDate = fmtDate(dueDate);

  // Scenario 1: Month is fully paid - Confirmation / Thank You message
  if (isPaidInFull) {
    if (lang === 'en') {
      return [
        `🧾 *PAYMENT CONFIRMATION* · ${comp}`,
        `Dear ${member.name} ${ticketStr},`,
        `Thank you for your payment! We have received your instalment in full for *Month ${month}* of chit *${groupName}*.`,
        `💰 *Amount Paid:* ${inr(paid)}`,
        `📅 *Month:* Month ${month}`,
        totalOutstanding > 0 ? `⚠️ *Other Pending Dues:* ${inr(totalOutstanding)}` : `✅ *All monthly dues are up to date!*`,
        `Thank you for your timely payment.`,
        phoneLineEn,
      ].filter(Boolean).join('\n');
    }

    if (lang === 'ta') {
      return [
        `🧾 *பணம் பெறப்பட்டதற்கான உறுதிப்படுத்தல்* · ${comp}`,
        `வணக்கம் ${member.name} ${ticketStrTa},`,
        `*{groupName}* சீட்டின் *மாதம் ${month}* தவணைத் தொகை முழுமையாகப் பெறப்பட்டது. மிக்க நன்றி!`,
        `💰 *செலுத்தப்பட்ட தொகை:* ${inr(paid)}`,
        `📅 *மாதம்:* ${month}-வது மாதம்`,
        totalOutstanding > 0 ? `⚠️ *மற்ற நிலுவைத் தொகை:* ${inr(totalOutstanding)}` : `✅ *தங்களின் அனைத்து தவணைகளும் செலுத்தப்பட்டுவிட்டன!*`,
        `தங்களின் உடனடி செலுத்தலுக்கு நன்றி.`,
        phoneLineTa,
      ].filter(Boolean).join('\n');
    }

    // Both English & Tamil
    return [
      `🧾 *PAYMENT CONFIRMATION / பணம் பெற்றுக் கொண்டோம்* · ${comp}`,
      `Dear ${member.name} ${ticketStr} / வணக்கம் ${member.name},`,
      `Group / குழு: *${groupName}* · Month / மாதம்: ${month}`,
      `💰 Amount Paid / செலுத்திய தொகை: *${inr(paid)}* (Paid in Full ✓)`,
      totalOutstanding > 0 ? `⚠️ Other Pending Dues / மற்ற நிலுவை: ${inr(totalOutstanding)}` : `✅ All dues up to date / நிலுவை ஏதுமில்லை!`,
      `Thank you for your timely payment! / நன்றி!`,
      phoneLineEn,
    ].filter(Boolean).join('\n');
  }

  // Scenario 2: Unpaid or Partial Balance Reminder
  if (lang === 'en') {
    return [
      `🔔 *CHIT PAYMENT REMINDER* · ${comp}`,
      `Dear ${member.name} ${ticketStr},`,
      `This is a friendly reminder regarding your chit instalment for *${groupName}*.`,
      `────────────────────────`,
      `📅 *Month:* Month ${month}`,
      `📆 *Due Date:* ${formattedDueDate}`,
      `💰 *Month Instalment:* ${inr(monthDue)}`,
      isPartial ? `💵 *Paid So Far:* ${inr(paid)}` : '',
      `⚠️ *Balanced Amount Due (Month ${month}):* ${inr(balance)}`,
      totalOutstanding > balance ? `📊 *Total Outstanding Balance:* ${inr(totalOutstanding)}` : '',
      `────────────────────────`,
      `Please clear the balanced amount at your earliest convenience. If already paid, please ignore this message.`,
      `Thank you,`,
      comp,
      phoneLineEn,
    ].filter(Boolean).join('\n');
  }

  if (lang === 'ta') {
    return [
      `🔔 *சீட்டுத் தவணை நினைவூட்டல்* · ${comp}`,
      `வணக்கம் ${member.name} ${ticketStrTa},`,
      `*{groupName}* சீட்டு மாதத் தவணை நிலுவைத் தொகை செலுத்துவதற்கான அன்பான நினைவூட்டல்.`,
      `────────────────────────`,
      `📅 *மாதம்:* ${month}-வது மாதம்`,
      `📆 *கடைசி தேதி:* ${formattedDueDate}`,
      `💰 *மாதத் தவணைத் தொகை:* ${inr(monthDue)}`,
      isPartial ? `💵 *இதுவரை செலுத்தியது:* ${inr(paid)}` : '',
      `⚠️ *செலுத்த வேண்டிய நிலுவைத் தொகை (Month ${month}):* ${inr(balance)}`,
      totalOutstanding > balance ? `📊 *மொத்த நிலுவைத் தொகை:* ${inr(totalOutstanding)}` : '',
      `────────────────────────`,
      `தயவுசெய்து நிலுவைத் தொகையை விரைவில் செலுத்துமாறு கேட்டுக்கொள்கிறோம். ஏற்கனவே செலுத்தியிருந்தால், இந்த செய்தியை புறக்கணிக்கவும்.`,
      `நன்றி,`,
      comp,
      phoneLineTa,
    ].filter(Boolean).join('\n');
  }

  // Both (English + தமிழ் Combined)
  return [
    `🔔 *PAYMENT REMINDER / சீட்டுத் தவணை நினைவூட்டல்* · ${comp}`,
    `Dear ${member.name} ${ticketStr} / வணக்கம் ${member.name},`,
    `Group / குழு: *${groupName}*`,
    `────────────────────────`,
    `📅 Month / மாதம்: Month ${month} (Due: ${formattedDueDate})`,
    `💰 Month Instalment / மாதத் தவணை: ${inr(monthDue)}`,
    isPartial ? `💵 Paid So Far / செலுத்தியது: ${inr(paid)}` : '',
    `⚠️ *Balanced Amount Due / நிலுவைத் தொகை:* ${inr(balance)}`,
    totalOutstanding > balance ? `📊 Total Outstanding / மொத்த நிலுவை: ${inr(totalOutstanding)}` : '',
    `────────────────────────`,
    `Please clear the balanced amount at your earliest. / தயவுசெய்து நிலுவைத் தொகையை விரைவில் செலுத்தவும்.`,
    `Thank you / நன்றி,`,
    comp,
    phoneLineEn,
  ].filter(Boolean).join('\n');
}

export interface ReminderDialogProps {
  member: Member;
  groupData: FullGroupData;
  company: CompanySettings;
  month: number;
  monthDue: number;
  paid: number;
  balance: number;
  dueDate: string;
  totalOutstanding: number;
  onClose: () => void;
}

export default function ReminderDialog({
  member,
  groupData,
  company,
  month,
  monthDue,
  paid,
  balance,
  dueDate,
  totalOutstanding,
  onClose,
}: ReminderDialogProps) {
  const [lang, setLang] = useState<ReminderLanguage>('both');
  // Phone split into country code + the rest; numbers saved without a code use the company's code.
  const initialPhone = splitWhatsAppNumber(member.phone || '', companyCountryCode(company));
  const [countryCode, setCountryCode] = useState(initialPhone.code);
  const [phone, setPhone] = useState(initialPhone.national);
  /** The phone as it should be saved: plain if it uses the company's code, otherwise with "+code". */
  const phoneToSave = () => (countryCode === companyCountryCode(company) ? phone.trim() : `+${countryCode} ${phone.trim().replace(/^0+/, '')}`);
  const phoneChanged = phoneToSave() !== (member.phone || '').trim();
  const [savePhone, setSavePhone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);

  // Generate default text based on language
  const defaultText = buildReminderMessage({
    lang,
    company,
    member: { ...member, phone },
    groupName: groupData.group.name,
    month,
    monthDue,
    paid,
    balance,
    totalOutstanding,
    dueDate,
  });

  const [customText, setCustomText] = useState(defaultText);

  // When language tab changes, update custom text
  const handleLangChange = (newLang: ReminderLanguage) => {
    setLang(newLang);
    const updated = buildReminderMessage({
      lang: newLang,
      company,
      member: { ...member, phone },
      groupName: groupData.group.name,
      month,
      monthDue,
      paid,
      balance,
      totalOutstanding,
      dueDate,
    });
    setCustomText(updated);
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(customText);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  const persistPhoneIfRequested = async () => {
    if (savePhone && phone && phoneChanged && member.id) {
      setSavingPhone(true);
      try {
        await api.update('members', member.id, { phone: phoneToSave() });
      } finally {
        setSavingPhone(false);
      }
    }
  };

  const handleSendWhatsApp = async () => {
    await persistPhoneIfRequested();
    const formatted = toWhatsAppNumber(phone, countryCode);
    window.open(waLink(formatted, customText), '_blank');
    onClose();
  };

  const handleSendAdminWhatsApp = async () => {
    const number = companyWhatsApp(company);
    if (!number) return;
    window.open(waLink(number, customText), '_blank');
  };

  const handleSendSms = async () => {
    await persistPhoneIfRequested();
    const formatted = formatSmsNumber(phone);
    const url = formatted ? `sms:${formatted}?body=${encodeURIComponent(customText)}` : `sms:?body=${encodeURIComponent(customText)}`;
    window.location.href = url;
  };

  const isFullPaid = balance <= 0 && paid > 0;

  return (
    <Modal
      title={`Send WhatsApp Reminder · ${member.name} (Month ${month})`}
      onRequestClose={onClose}
      wide
    >
      {/* Overview Stat Ribbon */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 10,
          background: 'var(--surface-soft, #f9fafb)',
          padding: '12px 16px',
          borderRadius: 'var(--r-md, 10px)',
          marginBottom: 16,
          border: '1px solid var(--hairline-soft, #e5e7eb)',
        }}
      >
        <div>
          <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Member / Group
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>
            {member.name} {member.ticketNo ? `(#${member.ticketNo})` : ''}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{groupData.group.name}</div>
        </div>

        <div>
          <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Month Due
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{inr(monthDue)}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Month {month} ({fmtDate(dueDate)})</div>
        </div>

        <div>
          <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Paid So Far
          </div>
          <div style={{ fontWeight: 600, fontSize: 14, color: paid > 0 ? '#15803d' : 'inherit' }}>
            {inr(paid)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            {isFullPaid ? '✓ Paid in full' : paid > 0 ? 'Split payment' : 'No payments yet'}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Balanced Amount
          </div>
          <div
            style={{
              fontWeight: 700,
              fontSize: 16,
              color: balance > 0 ? 'var(--error, #e11d48)' : '#15803d',
            }}
          >
            {balance > 0 ? inr(balance) : '₹0'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
            {totalOutstanding > balance ? `Total Chit Pending: ${inr(totalOutstanding)}` : 'Month balance'}
          </div>
        </div>
      </div>

      {/* Language Tabs */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={14} color="#e11d48" aria-hidden />
          <span>Select Reminder Language (செய்தி மொழி):</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${lang === 'both' ? 'btn-primary' : 'btn-utility'}`}
            onClick={() => handleLangChange('both')}
            style={{ fontWeight: 600 }}
          >
            🌟 Both (English + தமிழ்)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${lang === 'ta' ? 'btn-primary' : 'btn-utility'}`}
            onClick={() => handleLangChange('ta')}
            style={{ fontWeight: 600 }}
          >
            🇮🇳 தமிழ் (Tamil)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${lang === 'en' ? 'btn-primary' : 'btn-utility'}`}
            onClick={() => handleLangChange('en')}
            style={{ fontWeight: 600 }}
          >
            🇬🇧 English
          </button>
        </div>
      </div>

      {/* Message Preview & Editor */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label htmlFor="reminder-msg" style={{ fontSize: 13, fontWeight: 600 }}>
            WhatsApp Message Preview (Editable)
          </label>
          <button
            type="button"
            className="btn btn-utility btn-sm"
            onClick={handleCopy}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', fontSize: 12 }}
          >
            {copied ? <Check size={13} color="#15803d" /> : <Copy size={13} />}
            <span>{copied ? 'Copied!' : 'Copy text'}</span>
          </button>
        </div>
        <textarea
          id="reminder-msg"
          rows={10}
          value={customText}
          onChange={(e) => setCustomText(e.target.value)}
          style={{
            width: '100%',
            fontFamily: 'inherit',
            fontSize: 13,
            lineHeight: 1.5,
            padding: '10px 12px',
            borderRadius: 'var(--r-md, 8px)',
            border: '1px solid var(--hairline, #d1d5db)',
            background: 'var(--canvas, #fff)',
            resize: 'vertical',
          }}
        />
      </div>

      {/* Member Phone Number & Save Option */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          alignItems: 'center',
          background: 'var(--surface-soft, #f9fafb)',
          padding: '10px 14px',
          borderRadius: 'var(--r-md, 8px)',
          marginBottom: 16,
          border: '1px solid var(--hairline-soft, #e5e7eb)',
        }}
      >
        <div style={{ flex: '1 1 200px' }}>
          <label htmlFor="reminder-phone" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
            Member WhatsApp Phone Number
          </label>
          <div className="wa-field-row">
          <CountryCodeSelect value={countryCode} onChange={setCountryCode} />
          <input
            id="reminder-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 9876543210"
            style={{
              width: '100%',
              padding: '6px 10px',
              borderRadius: 6,
              border: '1px solid var(--hairline, #d1d5db)',
              fontSize: 14,
            }}
          />
          </div>
        </div>

        {phoneChanged && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer', marginTop: 18 }}>
            <input
              type="checkbox"
              checked={savePhone}
              onChange={(e) => setSavePhone(e.target.checked)}
            />
            <span>Save phone number to member profile</span>
          </label>
        )}
      </div>

      {/* Modal Actions */}
      <div className="modal-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        {companyWhatsApp(company) ? (
          <button
            type="button"
            className="btn btn-utility"
            onClick={handleSendAdminWhatsApp}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            title={`Send a copy to the company WhatsApp number (${companyWhatsAppLabel(company)})`}
          >
            <MessageCircle size={15} color="#16a34a" aria-hidden />
            <span>Send to Admin WhatsApp ({companyWhatsAppLabel(company)})</span>
          </button>
        ) : (
          <span className="muted small">No company WhatsApp number set (Settings).</span>
        )}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="btn btn-utility" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-utility"
            onClick={handleSendSms}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <MessageSquare size={15} color="#9333ea" aria-hidden />
            <span>SMS</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSendWhatsApp}
            disabled={savingPhone}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              background: '#16a34a',
              borderColor: '#16a34a',
              color: '#fff',
              fontWeight: 600,
            }}
          >
            <MessageCircle size={16} aria-hidden />
            <span>Send WhatsApp Reminder</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
