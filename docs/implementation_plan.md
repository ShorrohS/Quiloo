# Technical Implementation Plan — Quiloo Simple Interest Ledger Dashboard

This plan documents the specifications, administrative designs, database structure, and interface details for the branded **Quiloo** ledger application.

---

## 🏗️ Technical Architecture & Database Schema

The Quiloo platform relies on a secure Node/Express server serving a high-fidelity glassmorphic Single Page Application (SPA), connected dynamically to a cloud **Supabase PostgreSQL** database.

### 1. Database Definition (`schema.sql`)
The backend operates on three self-healing SQL tables:

```sql
-- 1. Transactions Registry
CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    date TIMESTAMP NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('disbursement', 'repayment', 'interest_payment')),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_transactions_date ON transactions(date);

-- 2. Administrative Configurations & Credentials Store
CREATE TABLE IF NOT EXISTS admin_config (
    key VARCHAR(50) PRIMARY KEY,
    value TEXT NOT NULL
);

-- 3. Business Vault Metadata Store
CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    file_url TEXT NOT NULL,
    category VARCHAR(100) DEFAULT 'Other',
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 2. Seeding Self-Healing Defaults
On startup, the node process runs checking scripts inside [db.js](file:///c:/Users/ssro2/OneDrive/Desktop/Projects/Web%20Apps/eggtracker/src/db.js) to ensure backward compatibility and auto-generate default settings if they are missing:
* Creates tables if missing.
* Runs table alterations to dynamically inject the `category` column to documents.
* Inserts the default seed parameters:
  * `admin_username`: `admin`
  * `admin_password`: `admin123`
  * `admin_email`: `rohit04bl@iimklive.com`
  * `agreement_start_date`: `""`
  * `agreement_end_date`: `""`
  * `agreement_interest_rate`: `"14"`

---

## 🔒 Administrative Controls & Authentication

### 1. Session Token Validation Flow
* Standard users are in **User View (Read-Only)**. They can view KPI stats, estimate future interest targets, inspect chronological ledger breakdown rows, read chart visualizations, and preview/download business files.
* Clicking **"Admin Access"** triggers a glassmorphic login modal. Logging in with correct credentials returns a secure session token.
* This token is saved in `localStorage.setItem('adminToken', token)` and automatically synced in memory to authorize all mutating actions (`POST /api/transactions`, `DELETE /api/transactions/:id`, `POST /api/admin/config`, `POST /api/documents/upload`, `DELETE /api/documents/:id`) using `Authorization: Bearer <token>` headers.

### 2. Auto-Reset Forgotten Credentials Flow
* Clicking **"Forgot credentials"** prompts a confirmation pop-up.
* Resolving "Yes" fires a secure post call to `/api/admin/forgot-password` which:
  1. Generates a random username (`admin_xxxxxx`) and password.
  2. Overwrites the active credentials securely in the database.
  3. Dispatches a high-fidelity HTML email to the linked recipient address `rohit04bl@iimklive.com` using **Nodemailer** SMTP.
  4. Prints recovery details to the backend server terminal log for fallback access in offline dev environments.

---

## 📂 Business Documents Vault Uploader

* **Category Selection**: Admins select standard document types before uploading:
  * `Agreement` (Purple badge sticker)
  * `Receipt` (Green badge sticker)
  * `Invoice` (Cyan badge sticker)
  * `Other` (Grey badge sticker)
* **Double-State Uploader Card**:
  * *State A (Dropzone)*: Features browse file labels and drag-and-drop triggers.
  * *State B (Selected details)*: Reveals computed file size (MB), file name, category selection select box, an explicit upload action button, and a reset cancel button.
* **Badged Search & Filters**: Client-side filtering badging is situated right above the document grid, letting users instantly view documents by matching categories or search strings in real-time.
* **Inline Image & PDF Previewer**: Triggers a preview overlay embedding imagery or scrollable PDF iframes, avoiding external browser redirects.

---

## 🇮🇳 Indian Rupee (₹) Currency Localization

To customize the Quiloo simple interest ledger for India, we localized all currency parameters:
* **Locale Format**: Set JS format standard to `en-IN` (grouped as Lakhs and Crores, e.g. `₹2,00,100.00` instead of standard `₹200,100.00`).
* **Visual Symbols**: Swapped dollar configurations in `index.html` forms, daily ledger accrued interest tables, and Chart.js axis callback ticks.
