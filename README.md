# Quiloo — Premium Daily Simple Interest Ledger & Documents Vault

**Quiloo** is a premium, high-fidelity glassmorphic financial transaction ledger designed for high-resolution widescreen monitors, standard laptops, tablets, and mobile screens. Customized specifically for Indian business operations, it calculates daily simple interest on shifting balances and formats all financial metrics using Indian numbering conventions (Lakhs and Crores) w/ the standard Rupee symbol (₹).

---

## 🚀 Key Functional Capabilities

* **Interactive Daily Ledger Engine**: Computes chronological daily principal, accrued interest, and liability shifting balances.
* **Persistent Agreement Configs**: Lets administrators lock agreement parameters (start date, end date, interest rate) directly in the database, allowing standard users to see dynamic EMI rates while locking edits.
* **Administrative Multi-Tier Authentication**: Encapsulates transactions behind a secure login console (`admin` / `admin123` default) that supports auto-reset credential mailers powered by Nodemailer (linked to `rohit04bl@iimklive.com`).
* **Categorized Business Documents Vault**: Connects directly to **Supabase Storage** to save and search business receipts, agreements, and invoices with instant in-app previews and filters.
* **Indian Locale Formatter (`en-IN` / `INR`)**: Handles financial figures using standard Indian Lakh/Crore grouping (e.g. `₹2,00,100.00`).

---

## 📁 Repository Directory Layout

```text
quiloo/
├── db/
│   └── schema.sql          # Self-healing database table definition rules
├── docs/                   # Host folder for high-fidelity documentation logs
│   ├── implementation_plan.md  # System layouts, architecture sequences & specifications
│   ├── task.md                 # Complete task roadmap checklist
│   └── walkthrough.md          # Complete project summary log & accomplishments
├── src/
│   ├── db.js               # Self-healing PostgreSQL pool and Supabase CRUD client
│   ├── server.js           # REST API services (express, verify token, nodemailer, uploads)
│   ├── utils/
│   │   └── ledger.js       # High-precision calendar interest calculator
│   └── public/
│       ├── css/
│       │   └── style.css   # Glassmorphic tokens, glowing backdrops & adaptive queries
│       ├── js/
│       │   └── app.js      # Client session drivers, base64 readers, and filters
│       └── index.html      # Rebranded semantic layout structure w/ admin overlays
├── .env                    # Cloud database & SMTP transporter keys
├── package.json            # Node project configuration & dependencies
└── README.md               # Main repository dashboard (this file)
```

---

## 📖 Deep-Dive Project Documentation

Please refer to these hosted documents inside the repository to review precise layout specs and task lists for future updates:

1. 📝 [**Technical Implementation Plan**](docs/implementation_plan.md) — Review exact database table specifications, session verification middleware sequences, base64 file uploader schemas, and localization systems.
2. 🗓️ [**Task Progress Checklist**](docs/task.md) — Review the complete development timeline checklist, covering backend layers, CSS overlays, logic connections, and cloud pushes.
3. 🏆 [**Functional Project Walkthrough**](docs/walkthrough.md) — Review full lists of accomplishments, from the in-memory synchronization fixes to category filtering, PDF inline previews, and mobile breakpoints overrides.
4. 📝 [**Change Log**](docs/change-log.md) — Review the latest session-level frontend layout and PWA install updates documented in markdown.
5. 🏛️ [**Application Architecture & Logic**](docs/architecture.md) — Review the detailed architecture, core database routing, security layout, and financial equations.

