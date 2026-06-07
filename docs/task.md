# Phase 3 Checklist — Tab 2 Maker-Checker Capital Expenditure Workflow

- [x] Database Schema & Policies Setup
  - [x] Modify `db/schema.sql` to add the `capex_ledger` table definitions and RLS policies
- [x] Database Client Upgrade (`src/db.js`)
  - [x] Implement query helpers for `capex_ledger` CRUD operations
  - [x] Update diagnostics check for the new table
  - [x] Seed in-memory fallback lists for Demo Mode
- [x] Backend Server REST & SSE APIs (`src/server.js`)
  - [x] Auto-provision the `invoices` Supabase Storage bucket on startup
  - [x] Implement `GET /api/capex-ledger` and `POST /api/capex-ledger` endpoints
  - [x] Implement `POST /api/capex-ledger/:id/verify` endpoint for Admin approvals
  - [x] Implement `DELETE /api/capex-ledger/:id` endpoint for Admins/Owners
  - [x] Setup Server-Sent Events (SSE) broadcasting route on `/api/capex-ledger/stream` for real-time subscription updates
- [x] Frontend HTML Layout (`src/public/index.html`)
  - [x] Replace old Tab 2 form with Maker-Checker inputs (Conditional required logic for Comments/Files)
  - [x] Integrate grid table columns (Date, Category, Amount, Comments, Invoice, Status, Validation Status, Actions)
- [x] Frontend Interaction and Real-Time Sync (`src/public/js/app.js` & `src/public/css/style.css`)
  - [x] Add CSS class variables and animation rules for status validations and real-time rows highlight
  - [x] Handle checkbox input constraints dynamically in JS
  - [x] Connect form submissions to new file uploads and API routes
  - [x] Open EventSource SSE stream inside Tab 2 and update status/validation symbols instantly

# Phase 4 Checklist — Assets & Liabilities Master & PnL Master View

- [x] Backend Financial Aggregation Engine
  - [x] Add backend endpoint `GET /api/reports/financials` in `src/server.js`
  - [x] Calculate cumulative cash flow balance up to cutoff date (Revenue + Disbursements - Opex - Capex - Repayments - Interest Payments)
  - [x] Calculate inventory valuation based on quail stock and egg inventory (cumulative eggs collected - sold)
  - [x] Calculate approved capex asset value (infrastructure, equipment, farm setup)
  - [x] Integrate Tab 3 outstanding principal and accrued simple interest calculations as of cutoff date
  - [x] Calculate PnL (gross egg sales, opex by category, accrued simple interest, net surplus) in date range
- [x] Frontend Reporting Views
  - [x] Create PnL Master and Assets & Liabilities side-by-side tables at the bottom of Tab 1
  - [x] Add date picker ("As on Date") and range inputs ("Start Date", "End Date")
  - [x] Connect filters to refresh and recalculate stats dynamically
- [x] Local Host Testing Setup
  - [x] Verify application boot and connection status on http://localhost:3000
