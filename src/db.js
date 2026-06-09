const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

let pool = null;
let supabase = null;

// Database Connection States
// Possible values: 'supabase' | 'postgres' | 'demo'
let dbType = 'demo'; 
let dbErrorDetails = null;
let showSupabaseInstructions = false;

// In-Memory Database for Demo Mode Fallback
let memoryTransactions = [
    {
        id: 1,
        date: '2026-05-01',
        amount: 10000.00,
        type: 'disbursement',
        notes: 'Initial business startup loan disbursement',
        created_at: new Date('2026-05-01T08:00:00Z')
    },
    {
        id: 2,
        date: '2026-05-10',
        amount: 3000.00,
        type: 'repayment',
        notes: 'First week revenue repayment',
        created_at: new Date('2026-05-10T12:00:00Z')
    },
    {
        id: 3,
        date: '2026-05-15',
        amount: 5000.00,
        type: 'disbursement',
        notes: 'Expansion capital disbursement',
        created_at: new Date('2026-05-15T09:30:00Z')
    },
    {
        id: 4,
        date: '2026-05-20',
        amount: 4500.00,
        type: 'repayment',
        notes: 'Mid-month performance repayment',
        created_at: new Date('2026-05-20T17:00:00Z')
    }
];
let memoryNextId = 5;

let memoryProfiles = [
    { id: 'mock-admin-uuid', username: 'admin', role: 'Admin' },
    { id: 'mock-user-uuid', username: 'user', role: 'Business_User' }
];

let memoryDailyOps = [
    {
        id: 1,
        date: '2026-05-01',
        eggs_collected: 120,
        feed_consumed_kg: 15.5,
        eggs_sold: 100,
        revenue: 500.00,
        notes: 'Normal production day',
        created_at: new Date('2026-05-01T18:00:00Z')
    },
    {
        id: 2,
        date: '2026-05-02',
        eggs_collected: 130,
        feed_consumed_kg: 16.0,
        eggs_sold: 120,
        revenue: 600.00,
        notes: 'Good collection rate',
        created_at: new Date('2026-05-02T18:00:00Z')
    }
];
let memoryDailyOpsNextId = 3;

let memoryCapex = [
    {
        id: 1,
        date: '2026-05-03',
        item_name: 'Automatic Egg Grader',
        amount: 25000.00,
        invoice_number: 'INV-2026-001',
        category: 'Equipment',
        notes: 'Grading machine for sorting egg sizes',
        created_at: new Date('2026-05-03T10:00:00Z')
    }
];
let memoryCapexNextId = 2;

let memoryShops = [
    { id: 1, name: 'Daily Egg Store', type: 'Regular', custom_egg_rate: 4.50, phone: '9876543210', status: 'Active', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 2, name: 'Local Cafe Hub', type: 'Regular', custom_egg_rate: 4.80, phone: '9876543211', status: 'Active', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 3, name: 'Weekend Street Market', type: 'Temporary', custom_egg_rate: 5.00, phone: '9876543212', status: 'Active', user_id: 'mock-user-uuid', created_at: new Date() }
];
let memoryShopsNextId = 4;

let memoryEggSales = [
    { id: 1, date: '2026-06-01', shop_id: 1, eggs_sold: 100, rate_applied: 4.50, total_revenue: 450.00, wholesale_buyout: false, wholesale_cost: 0, notes: 'Standard delivery', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 2, date: '2026-06-02', shop_id: 2, eggs_sold: 150, rate_applied: 4.80, total_revenue: 720.00, wholesale_buyout: false, wholesale_cost: 0, notes: 'Premium size delivery', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 3, date: '2026-06-03', shop_id: 3, eggs_sold: 80, rate_applied: 5.00, total_revenue: 400.00, wholesale_buyout: true, wholesale_cost: 320.00, notes: 'Wholesale flip buyout', user_id: 'mock-user-uuid', created_at: new Date() }
];
let memoryEggSalesNextId = 4;

let memoryDailyOpex = [
    { id: 1, date: '2026-06-01', category: 'Feed', amount: 350.00, description: 'Quail feed bag starter', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 2, date: '2026-06-02', category: 'Travel', amount: 120.00, description: 'Egg delivery fuel log', user_id: 'mock-user-uuid', created_at: new Date() },
    { id: 3, date: '2026-06-05', category: 'Land Lease', amount: 1500.00, description: 'Monthly partial land lease', user_id: 'mock-user-uuid', created_at: new Date() }
];
let memoryDailyOpexNextId = 4;

let memoryCapexLedger = [
    {
        id: 'mock-capex-uuid-1',
        date: '2026-06-01',
        category: 'Farm Setup',
        amount: 45000.00,
        file_url: null,
        bill_not_present: true,
        maker_comments: 'Purchased structural pipe from local welder - no bill generated',
        workflow_status: 'Approved',
        created_by: 'mock-user-uuid',
        verified_by: 'mock-admin-uuid',
        uploaded_at: new Date('2026-06-01T08:00:00Z'),
        verified_at: new Date('2026-06-01T10:00:00Z')
    },
    {
        id: 'mock-capex-uuid-2',
        date: '2026-06-03',
        category: 'Equipment',
        amount: 12500.00,
        file_url: '/uploads/mock_invoice_1.pdf',
        bill_not_present: false,
        maker_comments: 'Purchased 2 water pumps for brooder house',
        workflow_status: 'Data Entry - Done',
        created_by: 'mock-user-uuid',
        verified_by: null,
        uploaded_at: new Date('2026-06-03T12:00:00Z'),
        verified_at: null
    }
];

// Build Local PostgreSQL Pool Config
const pgConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
          user: process.env.PGUSER || 'postgres',
          password: process.env.PGPASSWORD || 'postgres',
          host: process.env.PGHOST || 'localhost',
          port: parseInt(process.env.PGPORT || '5432'),
          database: process.env.PGDATABASE || 'eggtracker',
      };

const connectionTimeout = 2000; // 2 seconds

async function initializeDatabase() {
    console.log('⚡ Initializing Database Connection...');
    
    // TIER 1: SUPABASE CLOUD
    if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
        console.log('☁️  Supabase credentials found. Testing connection to Supabase Cloud...');
        try {
            supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            
            // Perform test queries to check all tables' existence & API keys validity
            const testTx = await supabase.from('transactions').select('id').limit(1);
            const testConfig = await supabase.from('admin_config').select('key').limit(1);
            const testDocs = await supabase.from('documents').select('id').limit(1);
            const testProfiles = await supabase.from('profiles').select('id').limit(1);
            const testOps = await supabase.from('daily_operations').select('id').limit(1);
            const testCapex = await supabase.from('capex_invoices').select('id').limit(1);
            const testShops = await supabase.from('shops').select('id').limit(1);
            const testEggSales = await supabase.from('daily_egg_sales').select('id').limit(1);
            const testOpex = await supabase.from('daily_opex').select('id').limit(1);
            const testCapexLedger = await supabase.from('capex_ledger').select('id').limit(1);

            const missingTables = [];
            let connectionError = null;

            function isMissingTableError(err) {
                if (!err) return false;
                const msg = err.message || '';
                const code = err.code || '';
                return code === 'PGRST116' || code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table');
            }

            if (testTx.error) {
                if (isMissingTableError(testTx.error)) {
                    missingTables.push('transactions');
                } else {
                    connectionError = testTx.error;
                }
            }
            if (testConfig.error) {
                if (isMissingTableError(testConfig.error)) {
                    missingTables.push('admin_config');
                } else if (!connectionError) {
                    connectionError = testConfig.error;
                }
            }
            if (testDocs.error) {
                if (isMissingTableError(testDocs.error)) {
                    missingTables.push('documents');
                } else if (!connectionError) {
                    connectionError = testDocs.error;
                }
            }
            if (testProfiles.error) {
                if (isMissingTableError(testProfiles.error)) {
                    missingTables.push('profiles');
                } else if (!connectionError) {
                    connectionError = testProfiles.error;
                }
            }
            if (testOps.error) {
                if (isMissingTableError(testOps.error)) {
                    missingTables.push('daily_operations');
                } else if (!connectionError) {
                    connectionError = testOps.error;
                }
            }
            if (testCapex.error) {
                if (isMissingTableError(testCapex.error)) {
                    missingTables.push('capex_invoices');
                } else if (!connectionError) {
                    connectionError = testCapex.error;
                }
            }
            if (testShops.error) {
                if (isMissingTableError(testShops.error)) {
                    missingTables.push('shops');
                } else if (!connectionError) {
                    connectionError = testShops.error;
                }
            }
            if (testEggSales.error) {
                if (isMissingTableError(testEggSales.error)) {
                    missingTables.push('daily_egg_sales');
                } else if (!connectionError) {
                    connectionError = testEggSales.error;
                }
            }
            if (testOpex.error) {
                if (isMissingTableError(testOpex.error)) {
                    missingTables.push('daily_opex');
                } else if (!connectionError) {
                    connectionError = testOpex.error;
                }
            }
            if (testCapexLedger.error) {
                if (isMissingTableError(testCapexLedger.error)) {
                    missingTables.push('capex_ledger');
                } else if (!connectionError) {
                    connectionError = testCapexLedger.error;
                }
            }

            if (connectionError && missingTables.length === 0) {
                throw connectionError;
            }

            if (missingTables.length > 0) {
                dbType = 'demo';
                showSupabaseInstructions = true;
                dbErrorDetails = `Missing tables: ${missingTables.join(', ')}`;
                console.warn(`⚠️  Connected to Supabase successfully, but some tables are missing: ${missingTables.join(', ')}`);
                console.warn('👉 Action: Open your Supabase SQL Editor and run the contents of db/schema.sql.');
                return;
            }

            dbType = 'supabase';
            showSupabaseInstructions = false;
            dbErrorDetails = null;
            console.log('✅ Connected to Supabase Cloud Database successfully!');
            return;

        } catch (err) {
            console.warn(`⚠️  Supabase Cloud connection failed: ${err.message}`);
            dbErrorDetails = `Supabase Error: ${err.message}`;
            console.log('🔄 Falling back to Tier 2 (Local PostgreSQL)...');
        }
    }

    // TIER 2: LOCAL POSTGRESQL
    console.log('🔌 Connecting to local PostgreSQL database...');
    pool = new Pool({
        ...pgConfig,
        connectionTimeoutMillis: connectionTimeout
    });

    try {
        const client = await pool.connect();
        client.release();
        
        dbType = 'postgres';
        showSupabaseInstructions = false;
        dbErrorDetails = null;
        console.log('✅ Connected to local PostgreSQL database successfully!');

        // Run local schema runner if needed
        await ensureLocalSchemaExists();

    } catch (err) {
        // TIER 3: IN-MEMORY DEMO FALLBACK
        dbType = 'demo';
        showSupabaseInstructions = false;
        dbErrorDetails = dbErrorDetails 
            ? `${dbErrorDetails} | Postgres Error: ${err.message}`
            : `Postgres Error: ${err.message}`;
        
        console.warn('⚠️  PostgreSQL Database Connection Failed.');
        console.warn(`Reason: ${err.message}`);
        console.warn('🚀 EGGTRACKER will run in In-Memory Demo Mode with pre-seeded data.');
        console.warn('Check Supabase API keys or local PostgreSQL settings in the `.env` file.');
    }
}

// Local PostgreSQL Schema Runner
async function ensureLocalSchemaExists() {
    try {
        // Build schema framework locally and set pgcrypto dependencies
        await pool.query(`
            CREATE SCHEMA IF NOT EXISTS auth;
            CREATE TABLE IF NOT EXISTS auth.users (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                email VARCHAR(255),
                encrypted_password VARCHAR(255),
                raw_user_meta_data JSONB,
                raw_app_meta_data JSONB,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            
            -- Enable pgcrypto extension locally for password hashing (blowfish bf)
            CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
        `);

        // Read and execute schema script
        const schemaPath = path.join(__dirname, '../db/schema.sql');
        if (fs.existsSync(schemaPath)) {
            const schemaSql = fs.readFileSync(schemaPath, 'utf8');
            await pool.query(schemaSql);
            console.log('🎉 Database tables self-healed and created successfully from db/schema.sql!');
        } else {
            throw new Error('schema.sql file missing');
        }
    } catch (err) {
        console.error('❌ Failed to run local database schema:', err.message);
        throw err;
    }
}

// Get Connection Status Details
function getStatus() {
    return {
        dbType: showSupabaseInstructions ? 'supabase' : dbType,
        errorMessage: dbErrorDetails,
        showSupabaseInstructions,
        connectionConfig: {
            supabaseUrl: process.env.SUPABASE_URL || null,
            host: pgConfig.host || 'localhost',
            port: pgConfig.port || 5432,
            database: pgConfig.database || 'eggtracker',
            user: pgConfig.user || 'postgres'
        }
    };
}

// CRUD OPERATIONS

// 1. Get all transactions
async function getTransactions() {
    if (dbType === 'supabase' && !showSupabaseInstructions) {
        try {
            const { data, error } = await supabase
                .from('transactions')
                .select('*')
                .order('date', { ascending: true })
                .order('id', { ascending: true });
                
            if (error) throw error;
            return data;
        } catch (err) {
            console.error('Supabase fetch failed. Falling back to memory.', err.message);
            return [...memoryTransactions].sort((a, b) => new Date(a.date) - new Date(b.date));
        }
    }

    if (dbType === 'postgres') {
        try {
            const query = 'SELECT * FROM transactions ORDER BY date ASC, id ASC';
            const res = await pool.query(query);
            return res.rows;
        } catch (err) {
            console.error('Local database query failed. Returning memory copy.', err.message);
            return [...memoryTransactions].sort((a, b) => new Date(a.date) - new Date(b.date));
        }
    }

    // Default In-Memory / Demo fallback
    return [...memoryTransactions].sort((a, b) => new Date(a.date) - new Date(b.date));
}

// 2. Add a transaction
async function addTransaction({ date, amount, type, notes }) {
    const parsedAmount = Math.abs(parseFloat(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Amount must be a positive number');
    }
    if (!['disbursement', 'repayment', 'interest_payment'].includes(type)) {
        throw new Error('Type must be either "disbursement", "repayment", or "interest_payment"');
    }
    if (!date || isNaN(Date.parse(date))) {
        throw new Error('A valid date is required');
    }

    // Format transaction date to match database storage without timezones
    const formattedDate = date;

    if (dbType === 'supabase') {
        if (showSupabaseInstructions) {
            throw new Error('Supabase transactions table is missing. Run the SQL schema to enable writes.');
        }
        try {
            const { data, error } = await supabase
                .from('transactions')
                .insert([{ 
                    date: formattedDate, 
                    amount: parsedAmount, 
                    type, 
                    notes: notes || '' 
                }])
                .select();
                
            if (error) throw error;
            return data[0];
        } catch (err) {
            console.error('Supabase write failed.', err.message);
            throw err;
        }
    }

    if (dbType === 'postgres') {
        try {
            const query = `
                INSERT INTO transactions (date, amount, type, notes)
                VALUES ($1, $2, $3, $4)
                RETURNING *
            `;
            const values = [new Date(formattedDate), parsedAmount, type, notes || ''];
            const res = await pool.query(query, values);
            return res.rows[0];
        } catch (err) {
            console.error('Local database insert failed.', err.message);
            throw err;
        }
    }

    // In-memory write
    const newTx = {
        id: memoryNextId++,
        date: formattedDate,
        amount: parsedAmount,
        type: type,
        notes: notes || '',
        created_at: new Date()
    };
    memoryTransactions.push(newTx);
    return newTx;
}

// 3. Delete a transaction
async function deleteTransaction(id) {
    const txId = parseInt(id);
    if (isNaN(txId)) {
        throw new Error('Invalid transaction ID');
    }

    if (dbType === 'supabase') {
        if (showSupabaseInstructions) {
            throw new Error('Supabase database is not initialized yet.');
        }
        try {
            const { data, error } = await supabase
                .from('transactions')
                .delete()
                .eq('id', txId)
                .select();
                
            if (error) throw error;
            if (!data || data.length === 0) {
                throw new Error(`Transaction with ID ${txId} not found`);
            }
            return data[0];
        } catch (err) {
            console.error('Supabase delete failed.', err.message);
            throw err;
        }
    }

    if (dbType === 'postgres') {
        try {
            const query = 'DELETE FROM transactions WHERE id = $1 RETURNING *';
            const res = await pool.query(query, [txId]);
            if (res.rowCount === 0) {
                throw new Error(`Transaction with ID ${txId} not found`);
            }
            return res.rows[0];
        } catch (err) {
            console.error('Local database delete failed.', err.message);
            throw err;
        }
    }

    // In-memory delete
    const index = memoryTransactions.findIndex(tx => tx.id === txId);
    if (index === -1) {
        throw new Error(`Transaction with ID ${txId} not found`);
    }
    const deleted = memoryTransactions.splice(index, 1);
    return deleted[0];
}

// --- ADMIN CONFIG & DOCUMENTS OPERATIONS ---

let memoryConfigs = {
    admin_username: 'admin',
    admin_password: 'admin123',
    admin_email: 'rohit04bl@iimklive.com',
    agreement_start_date: '',
    agreement_end_date: '',
    agreement_interest_rate: '14'
};
let memoryDocuments = [];
let memoryDocNextId = 1;

async function getAdminConfig() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('admin_config').select('*');
        if (error) {
            console.error('Supabase fetch config failed:', error.message);
            return memoryConfigs;
        }
        const config = {};
        data.forEach(row => {
            config[row.key] = row.value;
        });
        return config;
    }

    if (dbType === 'postgres') {
        try {
            const res = await pool.query('SELECT * FROM admin_config');
            const config = {};
            res.rows.forEach(row => {
                config[row.key] = row.value;
            });
            return config;
        } catch (err) {
            console.error('Local PG fetch config failed:', err.message);
            return memoryConfigs;
        }
    }

    return memoryConfigs;
}

async function updateAdminConfig(key, value) {
    if (dbType === 'supabase') {
        const { error } = await supabase
            .from('admin_config')
            .upsert([{ key, value }]);
        if (error) throw error;
        return { key, value };
    }

    if (dbType === 'postgres') {
        const query = `
            INSERT INTO admin_config (key, value)
            VALUES ($1, $2)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
            RETURNING *
        `;
        const res = await pool.query(query, [key, value]);
        return res.rows[0];
    }

    memoryConfigs[key] = value;
    return { key, value };
}

async function getDocuments() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('documents')
            .select('*')
            .order('uploaded_at', { ascending: false });
        if (error) {
            console.error('Supabase fetch docs failed:', error.message);
            return memoryDocuments;
        }
        return data;
    }

    if (dbType === 'postgres') {
        try {
            const res = await pool.query('SELECT * FROM documents ORDER BY uploaded_at DESC');
            return res.rows;
        } catch (err) {
            console.error('Local PG fetch docs failed:', err.message);
            return memoryDocuments;
        }
    }

    return memoryDocuments;
}

async function addDocument({ filename, file_path, file_url, category }) {
    const docCategory = category || 'Other';
    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('documents')
            .insert([{ filename, file_path, file_url, category: docCategory }])
            .select();
        if (error) throw error;
        return data[0];
    }

    if (dbType === 'postgres') {
        const query = `
            INSERT INTO documents (filename, file_path, file_url, category)
            VALUES ($1, $2, $3, $4)
            RETURNING *
        `;
        const res = await pool.query(query, [filename, file_path, file_url, docCategory]);
        return res.rows[0];
    }

    const newDoc = {
        id: memoryDocNextId++,
        filename,
        file_path,
        file_url,
        category: docCategory,
        uploaded_at: new Date()
    };
    memoryDocuments.unshift(newDoc);
    return newDoc;
}

async function deleteDocument(id) {
    const docId = parseInt(id);
    if (isNaN(docId)) throw new Error('Invalid document ID');

    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('documents')
            .delete()
            .eq('id', docId)
            .select();
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('Document not found');
        return data[0];
    }

    if (dbType === 'postgres') {
        const query = 'DELETE FROM documents WHERE id = $1 RETURNING *';
        const res = await pool.query(query, [docId]);
        if (res.rowCount === 0) throw new Error('Document not found');
        return res.rows[0];
    }

    const idx = memoryDocuments.findIndex(d => d.id === docId);
    if (idx === -1) throw new Error('Document not found');
    const deleted = memoryDocuments.splice(idx, 1);
    return deleted[0];
}

async function verifyTablesExist() {
    if (supabase && showSupabaseInstructions) {
        console.log('🔄 Dynamically re-checking Supabase Cloud tables existence...');
        try {
            const testTx = await supabase.from('transactions').select('id').limit(1);
            const testConfig = await supabase.from('admin_config').select('key').limit(1);
            const testDocs = await supabase.from('documents').select('id').limit(1);
            const testProfiles = await supabase.from('profiles').select('id').limit(1);
            const testOps = await supabase.from('daily_operations').select('id').limit(1);
            const testCapex = await supabase.from('capex_invoices').select('id').limit(1);
            const testShops = await supabase.from('shops').select('id').limit(1);
            const testEggSales = await supabase.from('daily_egg_sales').select('id').limit(1);
            const testOpex = await supabase.from('daily_opex').select('id').limit(1);
            const testCapexLedger = await supabase.from('capex_ledger').select('id').limit(1);

            const missingTables = [];
            function isMissingTableError(err) {
                if (!err) return false;
                const msg = err.message || '';
                const code = err.code || '';
                return code === 'PGRST116' || code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table');
            }

            if (testTx.error && isMissingTableError(testTx.error)) missingTables.push('transactions');
            if (testConfig.error && isMissingTableError(testConfig.error)) missingTables.push('admin_config');
            if (testDocs.error && isMissingTableError(testDocs.error)) missingTables.push('documents');
            if (testProfiles.error && isMissingTableError(testProfiles.error)) missingTables.push('profiles');
            if (testOps.error && isMissingTableError(testOps.error)) missingTables.push('daily_operations');
            if (testCapex.error && isMissingTableError(testCapex.error)) missingTables.push('capex_invoices');
            if (testShops.error && isMissingTableError(testShops.error)) missingTables.push('shops');
            if (testEggSales.error && isMissingTableError(testEggSales.error)) missingTables.push('daily_egg_sales');
            if (testOpex.error && isMissingTableError(testOpex.error)) missingTables.push('daily_opex');
            if (testCapexLedger.error && isMissingTableError(testCapexLedger.error)) missingTables.push('capex_ledger');

            if (missingTables.length === 0) {
                console.log('🎉 All tables detected successfully! Disabling warning instructions banner.');
                showSupabaseInstructions = false;
                dbType = 'supabase';
                dbErrorDetails = null;
            } else {
                dbType = 'demo';
                dbErrorDetails = `Missing tables: ${missingTables.join(', ')}`;
            }
        } catch (err) {
            console.error('Failed to recheck Supabase tables:', err.message);
        }
    }
    return getStatus();
}

// --- TAB 1: DAILY OPERATIONS ---
async function getDailyOperations() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_operations').select('*').order('date', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM daily_operations ORDER BY date ASC');
        return res.rows;
    }
    return [...memoryDailyOps].sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function addDailyOperation({ date, eggs_collected, feed_consumed_kg, eggs_sold, revenue, notes }) {
    const parsedEggsCol = parseInt(eggs_collected);
    const parsedFeed = parseFloat(feed_consumed_kg);
    const parsedEggsSold = parseInt(eggs_sold);
    const parsedRevenue = parseFloat(revenue);

    if (isNaN(parsedEggsCol) || isNaN(parsedFeed) || isNaN(parsedEggsSold) || isNaN(parsedRevenue)) {
        throw new Error('All numeric fields must be valid numbers');
    }

    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('daily_operations')
            .insert([{ date, eggs_collected: parsedEggsCol, feed_consumed_kg: parsedFeed, eggs_sold: parsedEggsSold, revenue: parsedRevenue, notes: notes || '' }])
            .select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO daily_operations (date, eggs_collected, feed_consumed_kg, eggs_sold, revenue, notes)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `;
        const res = await pool.query(query, [date, parsedEggsCol, parsedFeed, parsedEggsSold, parsedRevenue, notes || '']);
        return res.rows[0];
    }
    const newOp = {
        id: memoryDailyOpsNextId++,
        date,
        eggs_collected: parsedEggsCol,
        feed_consumed_kg: parsedFeed,
        eggs_sold: parsedEggsSold,
        revenue: parsedRevenue,
        notes: notes || '',
        created_at: new Date()
    };
    memoryDailyOps.push(newOp);
    return newOp;
}

async function deleteDailyOperation(id) {
    const opId = parseInt(id);
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_operations').delete().eq('id', opId).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM daily_operations WHERE id = $1 RETURNING *', [opId]);
        return res.rows[0];
    }
    const idx = memoryDailyOps.findIndex(o => o.id === opId);
    if (idx === -1) throw new Error('Daily operation not found');
    return memoryDailyOps.splice(idx, 1)[0];
}

// --- TAB 2: CAPITAL EXPENDITURE & INVOICES ---
async function getCapexInvoices() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('capex_invoices').select('*').order('date', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM capex_invoices ORDER BY date ASC');
        return res.rows;
    }
    return [...memoryCapex].sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function addCapexInvoice({ date, item_name, amount, invoice_number, category, notes }) {
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Amount must be a positive number');
    }

    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('capex_invoices')
            .insert([{ date, item_name, amount: parsedAmount, invoice_number: invoice_number || '', category, notes: notes || '' }])
            .select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO capex_invoices (date, item_name, amount, invoice_number, category, notes)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `;
        const res = await pool.query(query, [date, item_name, parsedAmount, invoice_number || '', category, notes || '']);
        return res.rows[0];
    }
    const newCapex = {
        id: memoryCapexNextId++,
        date,
        item_name,
        amount: parsedAmount,
        invoice_number: invoice_number || '',
        category,
        notes: notes || '',
        created_at: new Date()
    };
    memoryCapex.push(newCapex);
    return newCapex;
}

async function deleteCapexInvoice(id) {
    const capexId = parseInt(id);
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('capex_invoices').delete().eq('id', capexId).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM capex_invoices WHERE id = $1 RETURNING *', [capexId]);
        return res.rows[0];
    }
    const idx = memoryCapex.findIndex(c => c.id === capexId);
    if (idx === -1) throw new Error('Capex invoice not found');
    return memoryCapex.splice(idx, 1)[0];
}

// User role check in profiles table
async function getProfileRole(userId) {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('profiles').select('role').eq('id', userId).single();
        if (error) {
            console.error('Failed to get profile role from Supabase:', error.message);
            return 'Business_User';
        }
        return data.role;
    }
    if (dbType === 'postgres') {
        try {
            const res = await pool.query('SELECT role FROM profiles WHERE id = $1', [userId]);
            if (res.rowCount > 0) return res.rows[0].role;
        } catch (err) {
            console.error('Failed to get profile role from local Postgres:', err.message);
        }
    }
    // Memory/Demo mode fallback
    const prof = memoryProfiles.find(p => p.id === userId);
    return prof ? prof.role : 'Business_User';
}

// --- SHOPS OPERATIONS ---
async function getShops() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('shops').select('*').order('name', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM shops ORDER BY name ASC');
        return res.rows;
    }
    return [...memoryShops].sort((a, b) => a.name.localeCompare(b.name));
}

async function addShop({ name, type, custom_egg_rate, phone, status, userId }) {
    const rate = parseFloat(custom_egg_rate);
    if (isNaN(rate) || rate < 0) throw new Error('Custom egg rate must be a non-negative number');
    if (!name || !type) throw new Error('Shop name and type are required');

    if (dbType === 'supabase') {
        const payload = { name, type, custom_egg_rate: rate, phone: phone || '', status: status || 'Active' };
        if (userId) payload.user_id = userId;
        const { data, error } = await supabase.from('shops').insert([payload]).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO shops (name, type, custom_egg_rate, phone, status, user_id)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `;
        const res = await pool.query(query, [name, type, rate, phone || '', status || 'Active', userId || null]);
        return res.rows[0];
    }
    const newShop = {
        id: memoryShopsNextId++,
        name,
        type,
        custom_egg_rate: rate,
        phone: phone || '',
        status: status || 'Active',
        user_id: userId || 'mock-user-uuid',
        created_at: new Date()
    };
    memoryShops.push(newShop);
    return newShop;
}

async function updateShop(id, { name, type, custom_egg_rate, phone, status, userId }) {
    const shopId = parseInt(id);
    const rate = parseFloat(custom_egg_rate);
    if (isNaN(rate) || rate < 0) throw new Error('Custom egg rate must be a non-negative number');

    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('shops')
            .update({ name, type, custom_egg_rate: rate, phone: phone || '', status: status || 'Active' })
            .eq('id', shopId)
            .select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            UPDATE shops 
            SET name = $1, type = $2, custom_egg_rate = $3, phone = $4, status = $5
            WHERE id = $6
            RETURNING *
        `;
        const res = await pool.query(query, [name, type, rate, phone || '', status || 'Active', shopId]);
        return res.rows[0];
    }
    const idx = memoryShops.findIndex(s => s.id === shopId);
    if (idx === -1) throw new Error('Shop not found');
    memoryShops[idx] = {
        ...memoryShops[idx],
        name,
        type,
        custom_egg_rate: rate,
        phone: phone || '',
        status: status || 'Active'
    };
    return memoryShops[idx];
}

async function deleteShop(id) {
    const shopId = parseInt(id);
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('shops').delete().eq('id', shopId).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM shops WHERE id = $1 RETURNING *', [shopId]);
        return res.rows[0];
    }
    const idx = memoryShops.findIndex(s => s.id === shopId);
    if (idx === -1) throw new Error('Shop not found');
    return memoryShops.splice(idx, 1)[0];
}

// --- DAILY EGG SALES OPERATIONS ---
async function getEggSales() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_egg_sales').select('*').order('date', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM daily_egg_sales ORDER BY date ASC');
        return res.rows;
    }
    return [...memoryEggSales].sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function addEggSale({ date, shop_id, eggs_sold, rate_applied, total_revenue, wholesale_buyout, wholesale_cost, notes, userId }) {
    const parsedShopId = parseInt(shop_id);
    const parsedEggs = parseInt(eggs_sold);
    const parsedRate = parseFloat(rate_applied);
    const parsedRevenue = parseFloat(total_revenue);
    const parsedWholesaleCost = parseFloat(wholesale_cost || 0);

    if (isNaN(parsedEggs) || isNaN(parsedRate) || isNaN(parsedRevenue)) {
        throw new Error('eggs_sold, rate_applied, and total_revenue must be valid numbers');
    }

    if (dbType === 'supabase') {
        const payload = {
            date,
            shop_id: parsedShopId || null,
            eggs_sold: parsedEggs,
            rate_applied: parsedRate,
            total_revenue: parsedRevenue,
            wholesale_buyout: !!wholesale_buyout,
            wholesale_cost: parsedWholesaleCost,
            notes: notes || ''
        };
        if (userId) payload.user_id = userId;
        const { data, error } = await supabase.from('daily_egg_sales').insert([payload]).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO daily_egg_sales (date, shop_id, eggs_sold, rate_applied, total_revenue, wholesale_buyout, wholesale_cost, notes, user_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING *
        `;
        const res = await pool.query(query, [
            date,
            parsedShopId || null,
            parsedEggs,
            parsedRate,
            parsedRevenue,
            !!wholesale_buyout,
            parsedWholesaleCost,
            notes || '',
            userId || null
        ]);
        return res.rows[0];
    }
    const newSale = {
        id: memoryEggSalesNextId++,
        date,
        shop_id: parsedShopId || null,
        eggs_sold: parsedEggs,
        rate_applied: parsedRate,
        total_revenue: parsedRevenue,
        wholesale_buyout: !!wholesale_buyout,
        wholesale_cost: parsedWholesaleCost,
        notes: notes || '',
        user_id: userId || 'mock-user-uuid',
        created_at: new Date()
    };
    memoryEggSales.push(newSale);
    return newSale;
}

async function deleteEggSale(id) {
    const saleId = parseInt(id);
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_egg_sales').delete().eq('id', saleId).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM daily_egg_sales WHERE id = $1 RETURNING *', [saleId]);
        return res.rows[0];
    }
    const idx = memoryEggSales.findIndex(s => s.id === saleId);
    if (idx === -1) throw new Error('Egg sale not found');
    return memoryEggSales.splice(idx, 1)[0];
}

// --- DAILY OPEX OPERATIONS ---
async function getDailyOpex() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_opex').select('*').order('date', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM daily_opex ORDER BY date ASC');
        return res.rows;
    }
    return [...memoryDailyOpex].sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function addDailyOpex({ date, category, amount, description, userId }) {
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 0) {
        throw new Error('Opex amount must be a positive number');
    }
    if (!['Land Lease', 'House Rent Storage', 'Feed', 'Travel', 'Miscellaneous'].includes(category)) {
        throw new Error('Invalid opex category');
    }

    if (dbType === 'supabase') {
        const payload = { date, category, amount: parsedAmount, description: description || '' };
        if (userId) payload.user_id = userId;
        const { data, error } = await supabase.from('daily_opex').insert([payload]).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO daily_opex (date, category, amount, description, user_id)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *
        `;
        const res = await pool.query(query, [date, category, parsedAmount, description || '', userId || null]);
        return res.rows[0];
    }
    const newOpex = {
        id: memoryDailyOpexNextId++,
        date,
        category,
        amount: parsedAmount,
        description: description || '',
        user_id: userId || 'mock-user-uuid',
        created_at: new Date()
    };
    memoryDailyOpex.push(newOpex);
    return newOpex;
}

async function deleteDailyOpex(id) {
    const opexId = parseInt(id);
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('daily_opex').delete().eq('id', opexId).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM daily_opex WHERE id = $1 RETURNING *', [opexId]);
        return res.rows[0];
    }
    const idx = memoryDailyOpex.findIndex(o => o.id === opexId);
    if (idx === -1) throw new Error('Opex not found');
    return memoryDailyOpex.splice(idx, 1)[0];
}

// --- TAB 2 CAPEX LEDGER OPERATIONS ---
async function getCapexLedger() {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('capex_ledger').select('*').order('date', { ascending: true });
        if (error) throw error;
        return data;
    }
    if (dbType === 'postgres') {
        const res = await pool.query('SELECT * FROM capex_ledger ORDER BY date ASC');
        return res.rows;
    }
    return [...memoryCapexLedger].sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function addCapexLedger({ date, category, amount, file_url, bill_not_present, maker_comments, created_by }) {
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 0) {
        throw new Error('Amount must be a non-negative number');
    }
    if (!['Farm Setup', 'Equipment', 'Storage Office Upkeep', 'Travel', 'Miscellaneous'].includes(category)) {
        throw new Error('Invalid capex category');
    }
    if (bill_not_present && (!maker_comments || maker_comments.trim() === '')) {
        throw new Error('Comments are strictly mandatory when bill is not present');
    }
    if (!bill_not_present && !file_url) {
        throw new Error('Bill or invoice file upload is required');
    }

    const payload = {
        date,
        category,
        amount: parsedAmount,
        file_url: file_url || null,
        bill_not_present: !!bill_not_present,
        maker_comments: maker_comments || '',
        workflow_status: 'Data Entry - Done',
        created_by: created_by || null,
        verified_by: null,
        uploaded_at: new Date(),
        verified_at: null
    };

    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('capex_ledger').insert([payload]).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            INSERT INTO capex_ledger (date, category, amount, file_url, bill_not_present, maker_comments, workflow_status, created_by, verified_by, uploaded_at, verified_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING *
        `;
        const res = await pool.query(query, [
            payload.date,
            payload.category,
            payload.amount,
            payload.file_url,
            payload.bill_not_present,
            payload.maker_comments,
            payload.workflow_status,
            payload.created_by,
            payload.verified_by,
            payload.uploaded_at,
            payload.verified_at
        ]);
        return res.rows[0];
    }
    
    // Demo Mode
    const crypto = require('crypto');
    const newRecord = {
        id: crypto.randomUUID(),
        ...payload,
    };
    memoryCapexLedger.push(newRecord);
    return newRecord;
}

async function verifyCapexLedger(id, { workflow_status, verified_by }) {
    if (!['Approved', 'Rejected'].includes(workflow_status)) {
        throw new Error('Status must be Approved or Rejected');
    }

    const verifiedAt = new Date();

    if (dbType === 'supabase') {
        const { data, error } = await supabase
            .from('capex_ledger')
            .update({ workflow_status, verified_by, verified_at: verifiedAt })
            .eq('id', id)
            .select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const query = `
            UPDATE capex_ledger 
            SET workflow_status = $1, verified_by = $2, verified_at = $3
            WHERE id = $4
            RETURNING *
        `;
        const res = await pool.query(query, [workflow_status, verified_by, verifiedAt, id]);
        return res.rows[0];
    }

    // Demo Mode
    const idx = memoryCapexLedger.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Capex ledger entry not found');
    memoryCapexLedger[idx] = {
        ...memoryCapexLedger[idx],
        workflow_status,
        verified_by,
        verified_at: verifiedAt
    };
    return memoryCapexLedger[idx];
}

async function deleteCapexLedger(id) {
    if (dbType === 'supabase') {
        const { data, error } = await supabase.from('capex_ledger').delete().eq('id', id).select();
        if (error) throw error;
        return data[0];
    }
    if (dbType === 'postgres') {
        const res = await pool.query('DELETE FROM capex_ledger WHERE id = $1 RETURNING *', [id]);
        return res.rows[0];
    }
    const idx = memoryCapexLedger.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Capex ledger entry not found');
    return memoryCapexLedger.splice(idx, 1)[0];
}

module.exports = {
    initializeDatabase,
    getStatus,
    verifyTablesExist,
    getTransactions,
    addTransaction,
    deleteTransaction,
    getAdminConfig,
    updateAdminConfig,
    getDocuments,
    addDocument,
    deleteDocument,
    getDailyOperations,
    addDailyOperation,
    deleteDailyOperation,
    getCapexInvoices,
    addCapexInvoice,
    deleteCapexInvoice,
    getProfileRole,
    memoryProfiles,
    memoryDailyOps,
    memoryCapex,
    getShops,
    addShop,
    updateShop,
    deleteShop,
    getEggSales,
    addEggSale,
    deleteEggSale,
    getDailyOpex,
    addDailyOpex,
    deleteDailyOpex,
    memoryShops,
    memoryEggSales,
    memoryDailyOpex,
    getCapexLedger,
    addCapexLedger,
    verifyCapexLedger,
    deleteCapexLedger,
    memoryCapexLedger,
    get supabase() { return supabase; }
};
