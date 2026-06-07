# Quiloo Application Architecture, Logic & Structure Documentation

This document provides a comprehensive technical overview of the **Quiloo** farm management system, including its multi-tier database router, security architecture, daily operation wizard, Maker-Checker expenditure system, and financial synthesis engine.

---

## 1. High-Level Architecture & Routing

Quiloo is built as a single-page-application (SPA) frontend with a Node.js Express backend. It utilizes a **three-tier database routing model** to guarantee operation under varying local or production database conditions.

```mermaid
graph TD
    A[Frontend Client App] -->|REST & SSE APIs| B[Express server.js]
    B -->|Database Helpers| C[db.js Client Router]
    C -->|Check Tier 1| D[Supabase Cloud]
    D -->|Fail / Missing Tables| E[Check Tier 2: Local PostgreSQL]
    E -->|Fail / Unreachable| F[Tier 3: In-Memory Demo Fallback]
```

### Multi-Tier Database Router Sequence
1. **Tier 1 (Supabase Cloud)**: Checked on start if `SUPABASE_URL` and `SUPABASE_KEY` are present. Queries are tested against 10 critical tables. If tables are missing or connection fails, it falls back to local PG.
2. **Tier 2 (Local PostgreSQL)**: Attempted on port 5432. Runs a self-healing schema check: if connection is successful but tables are missing, it runs `db/schema.sql` automatically to self-heal.
3. **Tier 3 (In-Memory Demo Mode)**: If both DBs are unreachable, it fallbacks to an in-memory data store seeded with sample transactions so all calculation engines and dashboards function correctly.

---

## 2. Role-Based Authentication & Security

Quiloo supports two user roles: **Admin** and **Business_User**.

- **Authentication Protocol**: JWT-based session tokens are transmitted in the HTTP headers (`Authorization: Bearer <token>`). Tokens are validated against Supabase Auth (Tier 1), local token lists (Tier 2), or mock tokens (Tier 3).
- **Endpoint Gating**:
  - `verifyAuthToken`: Gated middleware checking active user session and adding roles to request context (`req.user`, `req.role`).
  - `verifyAdminOnly`: Gated middleware verifying if role is strictly `'Admin'`. Restricted endpoints (like password resets, user creations, or Tab 3 write operations) throw 403 Forbidden on failure.
- **Admin User Management**: Leverages secure database RPC calls acting as `service_role` equivalents to allow administrators to:
  - Create new auth accounts and profile metadata securely.
  - Reset standard user passwords.
  - Cascade delete standard profiles.

---

## 3. Operations & Daily Wizard Logic

The **Daily Operations** panel (Tab 1) represents the primary data-entry portal for standard users.

### Wholesale Buy-and-Flip logic
Farming operations occasionally involve purchasing eggs from a third-party wholesaler and immediately reselling ("flipping") them to customers at cost to protect supply relationships.
- **Margin Neutrality**: Checking "Wholesale Buyout" forces the wholesale cost to equal the sales revenue generated.
- **Profit Impact**:
  $$\text{Net Profit Margin} = \text{Revenue} - \text{Wholesale Cost} = ₹0.00$$
- **Gross Throughput**: Tracks wholesale sales in **Gross Revenue** and cost under **Opex**, ensuring gross operations are accurately tracked without distorting net profit.

### Color-Coded Calendar Grid
Aggregates daily revenue and opex to render color-coded highlights:
$$\text{Net Daily Balance} = \text{Daily Revenue} - \text{Daily Opex}$$
- **Green**: Net Daily Balance $> 0$ (Surplus).
- **Red**: Net Daily Balance $< 0$ (Deficit).
- **Amber**: Net Daily Balance $= 0$ (Breakeven).
- **Gray Dashed**: No operations logged for this date (Missed Entry).

---

## 4. Tab 2: Maker-Checker Capex System

Tab 2 implements a strict Maker-Checker fund control protocol for Capital Expenditures.

- **The Maker (Standard User)**: Inputs date, category, amount, and comments. 
  - *Bill / Invoice Requirement*: If a bill is present, the upload is **mandatory**. If **"Bill/Invoice Not Present"** is checked, uploads are hidden, but a Comment is **strictly required** to justify the lack of an invoice.
- **The Checker (Admin User)**: Reviews the pending capex records and clicks **Accept** or **Reject**. Approved entries are capitalized as farm assets; rejected entries are ignored.
- **SSE Sync**: An EventSource stream (`/api/capex-ledger/stream`) listens for status updates. When an admin accepts/rejects a capex record, updates propagate instantly to all open maker screens in real time.

---

## 5. Financial Synthesis Engine (P&L and A&L)

Synthesizes data across all modules up to the filtered cutoff dates.

### 5.1 Profit & Loss (P&L) Master View (Date Range Aggregate)
Aggregates all revenues and operational expenditures within the `[StartDate, EndDate]` range.

- **Gross Revenue**:
  $$\text{Gross Revenue} = \sum \text{Revenue of normal egg sales} + \sum \text{Revenue of wholesale egg sales}$$
- **Operating Expenses**:
  $$\text{Opex} = \sum \text{Feed} + \sum \text{Travel} + \sum \text{Land Lease} + \sum \text{Rent/Storage} + \sum \text{Misc Opex} + \text{Accrued Simple Interest} + \text{Wholesale Cost}$$
- **Net Profit**:
  $$\text{Net Profit/Loss} = \text{Gross Revenue} - \text{Opex}$$

### 5.2 Simple Interest Accrual Algorithm
Accrues interest daily on a shifting principal balance using actual calendar days per year (handling leap years).
- **Daily Interest formula**:
  $$\text{Daily Interest} = \frac{\text{Outstanding Principal} \times \text{Annual Interest Rate}}{\text{Days In Year (365 or 366)}}$$
- **Accrued Interest in Range**: Sums the `dailyInterest` for all dates falling between `StartDate` and `EndDate`.

### 5.3 Assets & Liabilities (A&L) Master (Snapshot as of EndDate)
Calculates asset and liability balances accumulated from inception up to the selected **EndDate** cutoff.

#### Assets
1. **Cash Balance**: Accumulation of all cash inflows minus cash outflows:
   $$\text{Cash Balance} = (\text{Revenues} + \text{Disbursements}) - (\text{Opex} + \text{Approved Capex} + \text{Repayments} + \text{Interest Payments})$$
   *Note: Pending or rejected capex entries do not affect cash balance.*
2. **Quail Stock Value**: Constant baseline valuation ($₹50,000.00$).
3. **Egg Inventory Valuation**: Calculates the remaining egg stock and values it at the average selling rate:
   $$\text{Remaining Eggs} = \text{Cumulative Collected} - \text{Cumulative Sold}$$
   $$\text{Average Egg Rate} = \frac{\sum \text{Rate Applied}}{\text{Number of Sales}}$$
   $$\text{Inventory Value} = \text{Remaining Eggs} \times \text{Average Egg Rate}$$
4. **Infrastructure Equipment Assets**: Sum of all approved capex amount (excluding Miscellaneous category):
   $$\text{Equipment Assets} = \sum \text{Approved Capex (excluding Miscellaneous category)}$$
5. **Miscellaneous Assets**: Sum of approved capex of category `'Miscellaneous'`:
   $$\text{Misc Assets} = \sum \text{Approved Capex (category = Miscellaneous)}$$

#### Liabilities
1. **Remaining Principal**: The base loan principal outstanding as of the snapshot date, derived from the interest ledger.
2. **Cumulative Accrued Interest**: Cumulative accrued simple interest from inception up to the snapshot date.
3. **Miscellaneous Liabilities**: Baseline ledger liabilities ($₹0.00$).

---

## 6. Frontend CSS Tokens & Styling

The frontend employs a premium glassmorphic visual layout.

- **Backdrop Filters**: Applies `backdrop-filter: blur(20px)` and transparency colors to create layered glass panels.
- **HSL Themes**: Uses CSS custom properties to manage colors:
  ```css
  --accent-primary: #8b5cf6;    /* Violet */
  --accent-success: #10b981;    /* Emerald Green */
  --accent-danger: #ef4444;     /* Rose Red */
  --accent-warning: #f59e0b;    /* Amber */
  --accent-info: #6366f1;       /* Indigo */
  --border-color: rgba(255, 255, 255, 0.08);
  ```
- **Responsive Tables Grid**: Displays P&L and A&L tables side-by-side using CSS grid structures with adaptive auto-fit limits for tablets and smartphones.
