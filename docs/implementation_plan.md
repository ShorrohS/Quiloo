# Implementation Plan — Tab 2 Maker-Checker & Tab 1 Financial Reporting Engine

Implement a strict Maker-Checker fund utilization workflow for Tab 2 and synthesize a comprehensive Assets & Liabilities (A&L) Master and Profit & Loss (P&L) Master View reporting dashboard at the bottom of Tab 1.

---

## User Review Required

> [!IMPORTANT]
> **Financial Synthesis Engine**: The reporting engine dynamically aggregates data across four different modules: Daily Operations (Tab 1), Capital Expenditures (Tab 2), simple interest debt ledger configurations (Tab 3), and legacy collection data (`daily_operations`).
> **Accounting Definitions**:
> - **Gross Revenue**: Tracks total egg sales (normal + wholesale buyout flips). Wholesale flips cancel out as net-zero profit by tracking equal amounts under Operating Expenses.
> - **Operating Expenses**: Includes category-wise operational expenses (Feed, Travel, Land Lease, Rent, Misc) + accrued debt interest.
> - **Assets**: Live Cash Inflows accumulated (Cash Balance = Revenue + Disbursements - Opex - Capex - Repayments - Interest Payments) + Inventory Valuation (quail stock + remaining eggs calculated based on historical collection vs sales metrics) + Farm infrastructure asset value (Approved Capex).
> - **Liabilities**: Remaining Principal Outstanding + Cumulative Accrued Interest.
> - **Miscellaneous**: Isolated and displayed as standalone line items in both matrices.
> - **Time-Series Cutoffs**: PnL is aggregated over a date range (Start to End), while Assets & Liabilities (stock balances) are calculated as a snapshot up to the End Date (or "As on Date").

---

## Open Questions

*No open questions.* All specifications for the calculations and interface grids are fully mapped.

---

## Proposed Changes

### 1. Database Schema Updates

#### [MODIFY] [schema.sql](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/db/schema.sql)
*(Completed)* Added the `capex_ledger` table with `uuid` primary key, category and workflow checks, user foreign keys (`created_by`, `verified_by`), timestamps, and index definitions, along with complete RLS access policies.

### 2. Backend Aggregation Engine & APIs

#### [MODIFY] [db.js](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/db.js)
*(Completed)* Created query helper methods for `capex_ledger` CRUD (get, add, verify, delete) and seeded fallback memory collections for Demo Mode execution.

#### [MODIFY] [server.js](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/server.js)
* **Storage Bucket Projections**: Automatically provision the `invoices` Supabase Storage bucket on startup.
* **REST APIs**:
  - `GET /api/capex-ledger` & `POST /api/capex-ledger` (validates comments are mandatory if bill is absent, uploads invoice to bucket if present).
  - `POST /api/capex-ledger/:id/verify` (Admin verification gating: logs verified status, admin profile reference, and timestamp).
  - `DELETE /api/capex-ledger/:id` (gated deletion).
* **SSE Broadcasting**: Implement `/api/capex-ledger/stream` Server-Sent Events endpoint to instantly push verification status changes to active client sessions.
* **Financial Master Reports Endpoint**:
  - `GET /api/reports/financials?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`
  - Fetches and synthesizes logs up to `endDate` for Assets/Liabilities, and in `[startDate, endDate]` range for PnL.
  - Returns calculated metrics: Gross Revenue, Opex categories, Interest Accrued, Net Profit, Cash Balance, Inventory Value, Capex Infrastructure Value, Outstanding Principal, and Accrued Interest.

### 3. Frontend Reporting UI & Logic

#### [MODIFY] [index.html](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/public/index.html)
* **Tab 2 Form Redesign**: Implement input elements for Maker-Checker fields (Date, Amount, Category dropdown, "Bill/Invoice Not Present" checkbox, Comments, and File upload).
* **Tab 2 Grid Layout**: Structure columns showing Date, Category, Amount, Comments, Invoice download icon, Status badge, Validation symbol (red 'X' or green checkmark tick), and Approval buttons.
* **Tab 1 Reporting Section**: Append a "Financial reporting Master" section containing:
  - Date selectors: "Start Date", "End Date", and "As on Date" (synchronizes with End Date).
  - Side-by-side tables styled using premium glassmorphic CSS matching our dashboard layout.
  - **Left Table: PnL Master View** (Gross Revenue, Feed, Travel, Land Lease, Rent Storage, Interest Accrued, Miscellaneous, Net Profit/Loss).
  - **Right Table: Assets & Liabilities Master** (Assets: Cash Balance, Quail Stock, Egg Inventory, Equipment Assets, Misc Assets. Liabilities: Remaining Principal, Accrued Interest, Misc Liabilities).

#### [MODIFY] [style.css](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/public/css/style.css)
* Add badge designs for `'Data Entry - Done'`, `'Approved'`, and `'Rejected'` workflow states.
* Add clean styles for side-by-side reporting tables.

#### [MODIFY] [app.js](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/public/js/app.js)
* Attach dynamically enforced field constraints on `bill_not_present` change event.
* Open EventSource SSE stream inside Tab 2 and update status/validation symbols instantly.
* Call `/api/reports/financials` on date filter adjustments and render PnL / A&L rows.

---

## Verification Plan

### Automated/Unit Tests
- Verify successful server initialization log entries confirming connection status.

### Manual Verification
1. **Maker-Checker Flow**:
   - Log in as Maker, post an expense. Check that a red 'X' status symbol appears.
   - Log in as Admin, review and click "Accept". Check that the validation icon instantly flips to a green checkmark tick.
2. **Master Reports Flow**:
   - Change "Start Date" and "End Date" filters.
   - Confirm PnL aggregates values inside range, and A&L displays stock balances as of the "End Date".
   - Verify that wholesale buyout cost cancels out buyout revenue to keep net-zero profit impact.
   - Verify that approved capex values are correctly added to Assets, while pending/rejected capex is excluded.
