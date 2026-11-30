# Chit Fund Software

Desktop software for chit fund companies. Each company gets its own copy.
Data is saved on the office computer, so it works with no internet. Online sync comes later.

## What works now
- Create chit groups of both types, with every value editable by the Admin:
  - **Bid amount chit (ஏலச்சீட்டு):** payment starts low and rises each month; payout = payment x members.
  - **Fixed amount chit:** same payment every month; settlement set in stages that rise month by month.
- Organiser month (default month 2) pays the full collection to the organiser; can be changed or turned off.
- Month-by-month schedule with total paid per member, total collected, total paid out, organiser margin,
  and a warning if payouts ever exceed the money held.
- Calculations are tested against the real Nila ₹2,00,000 card and the ₹13,500 x 25 card (`src/engine/schedule.test.ts`).
- Contacts (add, edit, import from Excel .xlsx, CSV or phone .vcf) and members per group, with each month's winner.
- Collections: members pay between the 1st and 10th; record full or part payments, late fee per week after the 10th,
  sequential receipt numbers (R-000001) and a printable receipt.
- Payouts on the 15th: unpaid dues are deducted, a promissory note is required, members who stopped paying are
  warned about; printable payout voucher (P-000001).
- Reports: dues list, day book, monthly collection summary, group ledger, member statement, payouts register,
  with Print and Export CSV (opens in Excel with Tamil intact), and a dashboard.
- Tables can be searched, filtered, sorted, and rearranged by drag and drop.

## Run it on Windows
Needs Node.js 20 or newer (https://nodejs.org).

```
cd "E:\Chit Fund"
npm install
npm test            # checks the calculations against both cards
npm run desktop     # opens the desktop app
```

## Run in a browser
The same app also runs in Chrome or Edge, and keeps working offline there too.

```
cd "E:\Chit Fund"
npm run web         # for trying changes: http://localhost:5173 (or the next free port)
npm run web:prod    # the finished app: http://localhost:4173
```

- `web:prod` also prints a **Network** address (for example http://192.168.31.20:4173) that other computers and
  phones on the same Wi-Fi can open. Windows may ask to allow Node.js through the firewall the first time.
- After the first visit the browser keeps a copy of the app, so it opens without internet. In Chrome or Edge you
  can also use **Install app** in the address bar to get its own window and icon.
- **Data is kept separately** in the desktop app and in each browser. To move it, use Settings → **Backup (download)**
  in one and **Restore (from file)** in the other. Restore replaces everything in the place you restore into.

## Run in the desktop window (development)
`npm run desktop` opens the desktop window; `npm run dev` opens the same thing in a browser tab.

## Layout
- `src/engine/schedule.ts` — chit calculations (no UI, no storage)
- `src/engine/collections.ts` — dues, late fees, balances, payout deductions, receipt numbers, amount in words
- `src/reports/` — report calculations and CSV export
- `src/import/` — reading Excel, CSV and vCard contact files
- `src/db.ts` — local database on this computer
- `src/App.tsx`, `src/Collections.tsx`, `src/Payouts.tsx`, `src/Reports.tsx` — screens
- `src/styles.css` — Airbnb-style look, from `DESIGN.md`; font is Google Sans (bundled in `src/fonts.css`, works offline)
- `electron/main.cjs` — desktop window

## Next
Online sync.
