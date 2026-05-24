const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config();

let pool = null;
let isDemoMode = false;
let dbErrorDetails = null;

// In-Memory Database for Demo Mode Fallback
// Pre-seeded with dynamic real-world transactions for a beautiful first-look demonstration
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

// Build PostgreSQL Pool Config
const poolConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
          user: process.env.PGUSER || 'postgres',
          password: process.env.PGPASSWORD || 'postgres',
          host: process.env.PGHOST || 'localhost',
          port: parseInt(process.env.PGPORT || '5432'),
          database: process.env.PGDATABASE || 'eggtracker',
      };

// We will attempt connection with a short timeout to prevent slow startup
const connectionTimeout = 2000; // 2 seconds

async function initializeDatabase() {
    console.log('🔌 Connecting to PostgreSQL database...');
    
    // Create pool
    pool = new Pool({
        ...poolConfig,
        connectionTimeoutMillis: connectionTimeout
    });

    try {
        // Attempt a quick connection test query
        const client = await pool.connect();
        console.log('✅ Connected to PostgreSQL database successfully!');
        client.release();
        
        isDemoMode = false;
        dbErrorDetails = null;

        // Auto-run schema runner if needed
        await ensureSchemaExists();

    } catch (err) {
        isDemoMode = true;
        dbErrorDetails = err.message;
        
        console.warn('⚠️  PostgreSQL Database Connection Failed.');
        console.warn(`Reason: ${err.message}`);
        console.warn('🚀 EGGTRACKER will run in In-Memory Demo Mode with pre-seeded data.');
        console.warn('Customize database settings in the `.env` file to establish a database connection.');
    }
}

async function ensureSchemaExists() {
    try {
        // Check if table 'transactions' exists
        const checkTableQuery = `
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_name = 'transactions'
            );
        `;
        const res = await pool.query(checkTableQuery);
        const tableExists = res.rows[0].exists;

        if (!tableExists) {
            console.log('🗂️  Table "transactions" not found. Initializing schema automatically...');
            const schemaPath = path.join(__dirname, '../db/schema.sql');
            
            if (fs.existsSync(schemaPath)) {
                const schemaSql = fs.readFileSync(schemaPath, 'utf8');
                await pool.query(schemaSql);
                console.log('🎉 Database tables and indexes created successfully from db/schema.sql!');
            } else {
                console.error(`❌ Could not locate schema file at: ${schemaPath}`);
                throw new Error('schema.sql file missing');
            }
        } else {
            console.log('🗂️  Database schema is up to date.');
        }
    } catch (err) {
        console.error('❌ Failed to verify or run database schema:', err.message);
        throw err;
    }
}

// Database Status Getter
function getStatus() {
    return {
        isDemoMode,
        errorMessage: dbErrorDetails,
        connectionConfig: {
            host: poolConfig.host || 'localhost',
            port: poolConfig.port || 5432,
            database: poolConfig.database || 'eggtracker',
            user: poolConfig.user || 'postgres'
        }
    };
}

// CRUD Operations

// Get all transactions
async function getTransactions() {
    if (isDemoMode) {
        // Return sorted by date ascending
        return [...memoryTransactions].sort((a, b) => new Date(a.date) - new Date(b.date));
    }

    try {
        const query = 'SELECT * FROM transactions ORDER BY date ASC, id ASC';
        const res = await pool.query(query);
        return res.rows;
    } catch (err) {
        console.error('Database query failed. Returning memory copy.', err.message);
        // Fall back to memory copy temporarily if DB goes down during runtime
        return [...memoryTransactions].sort((a, b) => new Date(a.date) - new Date(b.date));
    }
}

// Add a transaction
async function addTransaction({ date, amount, type, notes }) {
    // Validate inputs
    const parsedAmount = Math.abs(parseFloat(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Amount must be a positive number');
    }
    if (!['disbursement', 'repayment'].includes(type)) {
        throw new Error('Type must be either "disbursement" or "repayment"');
    }
    if (!date || isNaN(Date.parse(date))) {
        throw new Error('A valid date is required');
    }

    const txDate = new Date(date);
    
    if (isDemoMode) {
        const newTx = {
            id: memoryNextId++,
            date: date,
            amount: parsedAmount,
            type: type,
            notes: notes || '',
            created_at: new Date()
        };
        memoryTransactions.push(newTx);
        return newTx;
    }

    try {
        const query = `
            INSERT INTO transactions (date, amount, type, notes)
            VALUES ($1, $2, $3, $4)
            RETURNING *
        `;
        const values = [txDate, parsedAmount, type, notes || ''];
        const res = await pool.query(query, values);
        return res.rows[0];
    } catch (err) {
        console.error('Database insert failed.', err.message);
        throw err;
    }
}

// Delete a transaction
async function deleteTransaction(id) {
    const txId = parseInt(id);
    if (isNaN(txId)) {
        throw new Error('Invalid transaction ID');
    }

    if (isDemoMode) {
        const index = memoryTransactions.findIndex(tx => tx.id === txId);
        if (index === -1) {
            throw new Error(`Transaction with ID ${txId} not found`);
        }
        const deleted = memoryTransactions.splice(index, 1);
        return deleted[0];
    }

    try {
        const query = 'DELETE FROM transactions WHERE id = $1 RETURNING *';
        const res = await pool.query(query, [txId]);
        if (res.rowCount === 0) {
            throw new Error(`Transaction with ID ${txId} not found`);
        }
        return res.rows[0];
    } catch (err) {
        console.error('Database delete failed.', err.message);
        throw err;
    }
}

module.exports = {
    initializeDatabase,
    getStatus,
    getTransactions,
    addTransaction,
    deleteTransaction
};
