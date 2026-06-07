# Walkthrough — Quiloo Farm Management & Financial Reporting Upgrades

We have completed the core features of the **Quiloo** application, building a robust farming operations manager, a capital expenditure Maker-Checker control engine, and a live side-by-side Financial Reporting Dashboard. Below is the comprehensive walkthrough of all systems.

---

## 1. Accomplished Features

### 🔑 Multi-Role Authentication & Session Management
- **Security Portal Login**: A premium glassmorphic overlay gating app access. Users can log in using Supabase accounts, local PG profiles, or click the **Admin Access** / **Business User** shortcut buttons to run in local test mode immediately.
- **Role Routing**:
  - **Admins**: Granted full access. Redirected to **Tab 3: Investment & Debt** with configuration options unlocked, and gains visibility of the **Admin Panel** to create users, reset passwords, and delete user profiles.
  - **Business Users**: Land on **Tab 1: Daily Operations**. Gated admin screens are completely hidden or marked read-only.
- **Logout Action**: Terminated securely and clears authorization credentials from storage.

---

### 🥚 Tab 1: Daily Operations Dashboard
- **Component A ("Shop Manager")**: Add/edit shop profiles, classify them as Regular/Temporary, and assign custom default price-per-egg rates. Registered shops display as premium HSL cards with inline delete/edit actions.
- **Component B ("Daily Log Entry Wizard")**: A quick-entry form to log operations. Selecting a customer shop auto-populates its default egg rate (overridable).
  - *Wholesale Buy-and-Flip*: Checkbox to flag a resale. Slides open a cost input box. The transaction is marked cost-neutral in Net Profit but tracks total gross throughput.
- **Component C ("Operational Calendar View")**: A monthly grid displaying net daily cash flow (Revenue - Opex) color-coded by performance:
  - **Green**: Surplus cash flow.
  - **Red**: Deficit/operational cost day.
  - **Amber**: Zero balance.
  - **Gray Dashed**: Missed entry reminder.
  - *Interaction*: Click a calendar date to automatically select it in the Daily Log Wizard.
- **Monthly KPI Summary**: Track Monthly Sales Revenue, Monthly Opex, and Net Cash Balance (PnL).

---

### 💼 Tab 2: Maker-Checker Capex Workflow
- **Data Entry (Maker)**: Log capital expenditures (Farm Setup, Equipment, Storage, Travel, Misc).
- **Conditional Requirements Check**:
  - Checking **"Bill/Invoice Not Present"** hides file uploads, makes Comments **strictly required**, and marks the item with a red `❌` invalid badge.
  - Leaving it unchecked makes file uploads **mandatory** and Comments optional. Uploads are converted to base64 and saved securely in Supabase Storage (`invoices` bucket) or local uploads folder.
- **Verification (Checker)**: Admins review pending entries and click **Accept** or **Reject** buttons. 
- **Real-Time Stream**: Using Server-Sent Events (SSE) `/api/capex-ledger/stream`, verification states propagate instantly to active client browsers without page reloads.

---

### 📊 Financial Master Reports (PnL and A&L Side-by-Side)
Located at the bottom of **Tab 1**, this engine synthesizes historical operations, capex, and Simple Interest ledger records.
- **Time-Series Controls**:
  - **Start Date** & **End Date / As on Date** inputs filter the statistics.
  - **Apply Filter** recalculates both tables in real-time.
- **Profit & Loss (P&L) Master View** (aggregates values inside the date range):
  - **Gross Revenues**: Quail Egg Sales Revenue (including wholesale flips).
  - **Operating Expenses**: Quail Feed, Travel, Land Lease, Rent/Storage, Accrued Simple Interest (from Tab 3), Wholesale Cost (neutralizing flip revenue), and Miscellaneous Operations.
  - Calculates **Net Profit/Loss**.
- **Assets & Liabilities (A&L) Master** (snapshot balance as of the End Date):
  - **Assets**: Cash Inflows Accumulated (Cash Balance) + Quail Stock Value + Egg Inventory Value + Equipment Infrastructure Assets + Miscellaneous Assets (Approved Capex).
  - **Liabilities**: Remaining Principal Outstanding + Cumulative Accrued Interest (from Tab 3) + Miscellaneous Liabilities.
  - Calculates **Net Balance (Assets - Liabilities)**.

---

## 2. Verification & Validation Results

We verified all functions using endpoint testing and simulated client-server operations on localhost.

### Financial Endpoint Test Result
Curls to the financials engine `/api/reports/financials` output the following synthesized payload:
```json
{
  "success": true,
  "pnl": {
    "grossRevenue": 1570.00,
    "feed": 350.00,
    "travel": 120.00,
    "lease": 1500.00,
    "rent": 0.00,
    "interestAccrued": 122.74,
    "misc": 0.00,
    "wholesaleFlipsCost": 320.00,
    "totalOpex": 2412.74,
    "netProfit": -842.74
  },
  "assetsLiabilities": {
    "cashBalance": -38220.00,
    "quailStock": 50000.00,
    "eggInventory": 0.00,
    "equipmentAssets": 45000.00,
    "miscAssets": 0.00,
    "remainingPrincipal": 7500.00,
    "accruedInterest": 125.62,
    "miscLiabilities": 0.00
  }
}
```

### Manual Testing Guide
To verify the features on your local environment:
1. Open [http://localhost:3000](http://localhost:3000) in your web browser.
2. **Multi-Role Test**:
   - Click **Admin Access** shortcut. Verify you are redirected to the *Investment & Debt* dashboard and see the *Admin Panel* tab.
   - Logout and click **Business User** shortcut. Verify you land on *Daily Operations* and gated tabs are hidden.
3. **Tab 2 Maker-Checker Test**:
   - Log in as Business User, go to *Capital Expenditure*, fill out the form.
   - Check "Bill/Invoice Not Present", type a comment, and submit. Look at the ledger: it shows status `Pending` and validation `❌`.
   - Log in as Admin in a separate tab, go to *Capital Expenditure*, and click **Accept** on the pending row. Look back at the first tab: the badge instantly flips to `Approved` and `✔️` via SSE stream!
4. **Time-Series Reporting Test**:
   - Go to the bottom of the *Daily Operations* tab.
   - Adjust the **Start Date** and **End Date** inputs. Click **Apply Filter**.
   - Verify that the tables update, displaying correct historical aggregates for both P&L (inside the range) and A&L (snapshot up to the End Date).
