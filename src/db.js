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
            
            // Perform test query to check table existence & API keys validity
            const { data, error } = await supabase
                .from('transactions')
                .select('id')
                .limit(1);
                
            if (error) {
                // If it's a table-missing error, let's capture it and keep Supabase mode active
                // but guide the user to create the table
                if (error.code === 'PGRST116' || error.message.includes('does not exist') || error.message.includes('Could not find the table') || error.code === '42P01') {
                    dbType = 'supabase';
                    showSupabaseInstructions = true;
                    dbErrorDetails = 'Table "transactions" does not exist in your Supabase project.';
                    console.warn('⚠️  Connected to Supabase successfully, but the "transactions" table is missing!');
                    console.warn('👉 Action: Open your Supabase SQL Editor and run the contents of db/schema.sql.');
                    return;
                } else {
                    throw error;
                }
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

module.exports = {
    initializeDatabase,
    getStatus,
    getTransactions,
    addTransaction,
    deleteTransaction
};
