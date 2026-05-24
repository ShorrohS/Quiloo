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

            if (connectionError && missingTables.length === 0) {
                throw connectionError;
            }

            if (missingTables.length > 0) {
                dbType = 'supabase';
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
        const checkTableQuery = `
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_name = 'transactions'
            );
        `;
        const res = await pool.query(checkTableQuery);
        const tableExists = res.rows[0].exists;

        if (!tableExists) {
            console.log('🗂️  Table "transactions" not found in local PG. Initializing schema automatically...');
            const schemaPath = path.join(__dirname, '../db/schema.sql');
            
            if (fs.existsSync(schemaPath)) {
                const schemaSql = fs.readFileSync(schemaPath, 'utf8');
                await pool.query(schemaSql);
                console.log('🎉 Database tables created successfully from db/schema.sql!');
            } else {
                throw new Error('schema.sql file missing');
            }
        } else {
            // Alter constraint if needed to support interest_payment
            try {
                await pool.query(`
                    ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
                    ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('disbursement', 'repayment', 'interest_payment'));
                `);
            } catch (err) {
                console.warn('⚠️  Could not update local transactions constraint:', err.message);
            }
        }

        // Dynamic checks and migrations for new admin tables locally
        const checkConfigTable = await pool.query(`
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_name = 'admin_config'
            );
        `);
        if (!checkConfigTable.rows[0].exists) {
            console.log('🗂️  Table "admin_config" not found locally. Initializing and seeding defaults...');
            await pool.query(`
                CREATE TABLE IF NOT EXISTS admin_config (
                    key VARCHAR(50) PRIMARY KEY,
                    value TEXT NOT NULL
                );
                INSERT INTO admin_config (key, value) VALUES
                ('admin_username', 'admin'),
                ('admin_password', 'admin123'),
                ('admin_email', 'rohit04bl@iimklive.com'),
                ('agreement_start_date', ''),
                ('agreement_end_date', ''),
                ('agreement_interest_rate', '14')
                ON CONFLICT (key) DO NOTHING;
            `);
        }

        const checkDocsTable = await pool.query(`
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_name = 'documents'
            );
        `);
        if (!checkDocsTable.rows[0].exists) {
            console.log('🗂️  Table "documents" not found locally. Creating docs table...');
            await pool.query(`
                CREATE TABLE IF NOT EXISTS documents (
                    id SERIAL PRIMARY KEY,
                    filename VARCHAR(255) NOT NULL,
                    file_path TEXT NOT NULL,
                    file_url TEXT NOT NULL,
                    category VARCHAR(100) DEFAULT 'Other',
                    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            `);
        } else {
            // Self-healing migration for existing databases to add category column
            try {
                await pool.query(`
                    ALTER TABLE documents ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'Other';
                `);
            } catch (err) {
                console.warn('⚠️  Could not run documents category column alteration check:', err.message);
            }
        }
    } catch (err) {
        console.error('❌ Failed to run local database schema:', err.message);
        throw err;
    }
}

// Get Connection Status Details
function getStatus() {
    return {
        dbType, // 'supabase' | 'postgres' | 'demo'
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
    if (dbType === 'supabase' && showSupabaseInstructions) {
        console.log('🔄 Dynamically re-checking Supabase Cloud tables existence...');
        try {
            const testTx = await supabase.from('transactions').select('id').limit(1);
            const testConfig = await supabase.from('admin_config').select('key').limit(1);
            const testDocs = await supabase.from('documents').select('id').limit(1);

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

            if (missingTables.length === 0) {
                console.log('🎉 All tables detected successfully! Disabling warning instructions banner.');
                showSupabaseInstructions = false;
                dbErrorDetails = null;
            } else {
                dbErrorDetails = `Missing tables: ${missingTables.join(', ')}`;
            }
        } catch (err) {
            console.error('Failed to recheck Supabase tables:', err.message);
        }
    }
    return getStatus();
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
    deleteDocument
};
