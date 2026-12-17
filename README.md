# PULSE – Smart Expense Tracker

PULSE is a business expense management mobile application built for **RSR Technologies** using **React Native**, **Expo SDK 54**, **TypeScript**, **Node.js / Express**, **PostgreSQL**, **On-Device SQLite**, and optional **Google Sheets** ledger sync.

---

## Key Features

### 1. Dual Storage Modes
- **On-Device SQLite (Standalone Offline Mode)**: Built-in `expo-sqlite` database (`pulse_expenses.db`) and permanent receipt storage (`documentDirectory/receipts/`) so a standalone APK works immediately on any Android phone without requiring a server.
- **Multi-User Server Mode (Express + PostgreSQL + Google Sheets Sync)**:
  - **JWT Authentication & Roles (`Admin` / `Employee`)**: First registered user becomes `admin`; subsequent registrations become `employee`. Admins can promote/demote or disable accounts in **Settings → Team Management**.
  - **PostgreSQL Receipt Storage (`receipt_files`)**: Uploaded receipt images/PDFs are stored in PostgreSQL (`BYTEA`) and served via authenticated `GET /api/receipts/:id`, so receipts persist across cloud server restarts without requiring external S3 buckets.
  - **Automatic Google Sheets Mirror Sync**: Whenever an expense is added, edited, or deleted on any phone, the Express backend automatically pushes the change (`upsert` / `delete`) to your Google Sheet via Google Apps Script (`server/google-apps-script/Code.gs`). Admins can also run a full sync anytime from **Settings → Sync Google Sheets**.
  - **Auto-Sync on App Resume**: Returning to the app automatically refreshes expenses added by teammates.

### 2. Dynamic Financial Dashboard & Advanced Analytics
- **Combined AND Filtering**: Filter simultaneously by **Project Name** (searchable dropdown), **Username** across **Paid By**, **Consolidated Paid By**, or **Created By** (searchable dropdown), **Start Date**, **End Date**, and **8 Quick Date Presets** (`Today`, `Last 7 Days`, `Last 30 Days`, `This Month`, `Last Month`, `This Quarter`, `This Year`, `All Time`) with **Apply Filter** and **Reset Filter**.
- **6 Dynamic Financial KPI Cards**: Total Expenses (`₹1,50,000.00` formatting), Transactions, Average Expense, Projects, Users, and Highest Expense.
- **Interactive Charts & Breakdowns**:
  - **Project-Wise Expenses**: Interactive bar chart and breakdown list; tap any project bar/row to filter the dashboard to that project.
  - **User-Wise Analysis**: Compare spending across **Paid By**, **Consolidated Paid By**, and **Created By** without mixing legacy payers with authenticated submitters; tap any user row to filter.
  - **Date-Wise Expense Trend**: Auto / Daily / Weekly / Monthly trend chart that adapts to the selected date range.
  - **Payment Type Analysis**: Interactive SVG donut chart (`react-native-svg`) showing real payment types (`UPI`, `CASH`, `Card`, `Bank Transfer`, `Cheque`, `Other`) with amounts, counts, and percentages.
  - **Category-Wise Breakdown**: Category totals and transaction counts across workbook and operational categories.
- **Filtered Transactions Table & Audit Safety**: Search, sort by date or amount, view receipt/details, **Archive** or permanently **Delete** records with confirmation and PostgreSQL audit trail (`expense_audit_logs`), and **Export Filtered CSV**.

### 3. Add, Edit, Search, Filter & Excel Workbook Import
- Existing project quick-picks, `₹` validation, interactive calendar date picker, Payment Type & Category dropdowns, Paid By, Consolidated Paid By, Vendor / Payee, Paid For, description, camera/gallery receipt capture & preview.
- **Excel Workbook Importer (`server/importExcel.js`)**: Imports the raw `Expenses` sheet (avoiding `PIVOT- Expenses` discrepancies/`#REF!` errors), parses Excel serial dates and INR currency amounts, and records `IMPORT_EXCEL` audit entries.

---

## Folder Structure

```text
PULSE_Expense_Tracker_Antigravity/
├── mobile/                              # React Native + Expo mobile app
│   ├── app/
│   │   ├── _layout.tsx                  # Root layout & SafeAreaProvider
│   │   └── index.tsx                    # Main navigation, screens & AppState sync
│   ├── src/
│   │   ├── api.ts                       # Unified client (SQLite local / Express JWT API)
│   │   ├── localDb.ts                   # On-device SQLite + permanent receipt files
│   │   ├── constants.ts                 # Categories, payment types, date/INR helpers
│   │   ├── types.ts                     # TypeScript domain models
│   │   ├── utils/
│   │   │   ├── calculations.ts          # Dashboard & filtering/sorting logic
│   │   │   └── exportCsv.ts             # CSV report builder & native share/download
│   │   └── components/
│   │       ├── AuthScreen.tsx           # Multi-user Sign In / Create Account screen
│   │       ├── Common.tsx               # StatCard, Panel, EmptyState, Banners
│   │       ├── DashboardCharts.tsx      # Project, User, Trend, Donut & Category charts
│   │       ├── DashboardFiltersBar.tsx  # Collapsible combined AND filters + date presets
│   │       ├── DatePickerModal.tsx      # Interactive calendar date picker
│   │       ├── ExpenseCard.tsx          # Transaction card with RBAC actions
│   │       ├── ExpenseDetailModal.tsx   # Full transaction, Archive & receipt viewer
│   │       ├── ExpenseFormModal.tsx     # Add / Edit expense form
│   │       ├── PickerModal.tsx          # Dropdown option sheet
│   │       ├── ProjectDetailModal.tsx   # Project summary & history modal
│   │       ├── SearchablePickerModal.tsx # Debounced searchable dropdown modal
│   │       └── SettingsView.tsx         # Auth account, Team RBAC, Sheets sync & CSV
│   ├── tests/
│   ├── app.json
│   ├── eas.json
│   └── package.json
├── server/                              # Express REST API & PostgreSQL schema
│   ├── google-apps-script/
│   │   └── Code.gs                      # Apps Script Web App for Google Sheets sync
│   ├── tests/api.test.js                # Auth, RBAC, Excel parser, dashboard & Sheets tests
│   ├── .env.example
│   ├── Dockerfile
│   ├── dashboardStats.js                # Server-side dashboard KPI & chart aggregations
│   ├── importExcel.js                   # Excel Expenses sheet importer (npm run import-excel)
│   ├── package.json
│   ├── schema.sql                       # users, expenses, receipt_files, expense_audit_logs
│   ├── server.js                        # Express API + JWT + RBAC + /api/expenses/dashboard
│   └── sheetsSync.js                    # Automatic Google Sheets webhook sync
├── docker-compose.yml
└── README.md
```

---

## Connecting Cloud PostgreSQL + Multi-User Server + Google Sheets

### 1. Provision Cloud PostgreSQL
Create a PostgreSQL database on **Neon**, **Supabase**, **Render**, or **Railway** and copy your `DATABASE_URL`.

### 2. Optional: Set Up Automatic Google Sheets Sync
1. Create a Google Sheet for your company expenses.
2. Open **Extensions → Apps Script**, paste the contents of `server/google-apps-script/Code.gs`, and save.
3. *(Recommended)* In **Project Settings → Script Properties**, add `SYNC_SECRET` with a random secret string.
4. Click **Deploy → New deployment → Web app**:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
5. Copy the generated Web App URL.

### 3. Deploy & Configure `server/`
Set these environment variables on your Node host (Render / Railway / VPS) or in `server/.env`:
```env
PORT=4000
DATABASE_URL=postgresql://...
PGSSL=true
JWT_SECRET=<long-random-secret>
GOOGLE_SHEETS_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
GOOGLE_SHEETS_SECRET=<same-secret-as-SYNC_SECRET>
CORS_ORIGIN=*
```
Start the API (`npm install && npm start`). `schema.sql` automatically creates the `users`, `expenses`, and `receipt_files` tables. Verify `https://<your-api>/api/health` returns `{"ok":true,"database":"connected","storage":"postgres-receipts","auth":"jwt"}`.

### 4. Import Historical Expenses from Excel (Optional)
Place your Excel workbook (for example `expense tracker - RSS.xlsx`) inside `server/` or pass its path explicitly to import raw records from the `Expenses` sheet into PostgreSQL:
```bash
cd server
npm run import-excel -- "path/to/expense tracker - RSS.xlsx"
```

### 5. Connect the Mobile App / APK
1. Open **PULSE Expense Tracker** → **Settings** → **Storage Mode** → select **Multi-User Server**.
2. Enter `https://<your-api>/api` under **Express API Endpoint** and tap **Save & Reconnect**.
3. Sign in or create an account (the first user registered on a fresh database becomes **Admin**; later signups start as **Employee**).

### Key Dashboard & Audit API Endpoints
- `GET /api/expenses/dashboard?projectName=&username=&paidByGroup=&createdBy=&startDate=&endDate=&trendGranularity=&q=&sort=` — Server-side parameterized AND-filtered KPIs, project/user/payment/category summaries, date trend series, filter options, and filtered transactions.
- `POST /api/expenses/:id/archive` — Archive an expense without losing audit history (`expense_audit_logs`).
- `GET /api/audit` — View recent `CREATE`, `UPDATE`, `ARCHIVE`, `DELETE`, and `IMPORT_EXCEL` audit entries.

---

## Verification & Build Commands

**Server tests:**
```bash
cd server
npm install
npm test
```

**Mobile checks:**
```bash
cd mobile
npm install
npm run typecheck
npm test
npx expo-doctor
```

**Rebuild Android APK via EAS:**
```bash
cd mobile
npx eas build --platform android --profile preview
```
