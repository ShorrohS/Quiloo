CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    date TIMESTAMP NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('disbursement', 'repayment', 'interest_payment')),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index on date for faster chronological queries
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);

-- Administrative configurations table (self-healing settings and credentials)
CREATE TABLE IF NOT EXISTS admin_config (
    key VARCHAR(50) PRIMARY KEY,
    value TEXT NOT NULL
);

-- Seed default administrative settings
INSERT INTO admin_config (key, value) VALUES
('admin_username', 'admin'),
('admin_password', 'admin123'),
('admin_email', 'rohit04bl@iimklive.com'),
('agreement_start_date', ''),
('agreement_end_date', ''),
('agreement_interest_rate', '14')
ON CONFLICT (key) DO NOTHING;

-- Business documents metadata table
CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    file_url TEXT NOT NULL,
    category VARCHAR(100) DEFAULT 'Other',
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

