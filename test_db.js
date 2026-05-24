const { createClient } = require('@supabase/supabase-js');
const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, './.env') });

console.log('======================================================');
console.log('🍳 EGGTRACKER DATABASE CONNECTION DIAGNOSTIC UTILITY');
console.log('======================================================\n');

async function runDiagnostics() {
    console.log('📂 1. Checking Environment Variables...');
    console.log(`- SUPABASE_URL: ${process.env.SUPABASE_URL || 'Missing (⚠️ )'}`);
    console.log(`- SUPABASE_KEY: ${process.env.SUPABASE_KEY ? ('Present (' + process.env.SUPABASE_KEY.length + ' chars)') : 'Missing (⚠️ )'}`);
    console.log(`- Local PostgreSQL DB: ${process.env.PGDATABASE || 'eggtracker'} on host ${process.env.PGHOST || 'localhost'}:${process.env.PGPORT || '5432'}\n`);

    let supabaseConnected = false;
    let postgresConnected = false;

    // Test Supabase Connection
    if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
        console.log('☁️  2. Testing Connection to Supabase Cloud...');
        try {
            const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            console.log('   - Initialized Supabase client successfully.');
            
            console.log('   - Querying "transactions" table structure...');
            const { data, error } = await supabase
                .from('transactions')
                .select('*')
                .limit(5);

            if (error) {
                console.error(`   ❌ Supabase query failed: ${error.message} (Code: ${error.code})`);
                if (error.code === 'PGRST116' || error.message.includes('does not exist') || error.code === '42P01') {
                    console.log('\n👉 ACTION REQUIRED: The "transactions" table is missing in Supabase!');
                    console.log('   Please run the contents of "db/schema.sql" in your Supabase SQL Editor.');
                }
            } else {
                console.log('   ✅ SUCCESS: Connected to Supabase Cloud database successfully!');
                console.log(`   - Found ${data.length} records in "transactions" table.`);
                supabaseConnected = true;
            }
        } catch (err) {
            console.error(`   ❌ Supabase Connection Exception: ${err.message}`);
        }
    } else {
        console.log('☁️  2. Skipping Supabase (credentials not complete in .env)\n');
    }

    console.log('\n🔌 3. Testing Connection to Local PostgreSQL...');
    const pgConfig = process.env.DATABASE_URL
        ? { connectionString: process.env.DATABASE_URL }
        : {
              user: process.env.PGUSER || 'postgres',
              password: process.env.PGPASSWORD || 'postgres',
              host: process.env.PGHOST || 'localhost',
              port: parseInt(process.env.PGPORT || '5432'),
              database: process.env.PGDATABASE || 'eggtracker',
          };

    const pool = new Pool({
        ...pgConfig,
        connectionTimeoutMillis: 2000
    });

    try {
        const client = await pool.connect();
        console.log('   ✅ SUCCESS: Connected to local PostgreSQL database!');
        postgresConnected = true;
        
        const res = await client.query('SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = $1);', ['transactions']);
        const tableExists = res.rows[0].exists;
        console.log(`   - Table "transactions" exists in local PG: ${tableExists ? 'Yes (✅)' : 'No (⚠️ )'}`);
        
        if (!tableExists) {
            console.log('👉 ACTION REQUIRED: Local schema needs initialization. Run "node src/server.js" to auto-initialize.');
        }

        client.release();
    } catch (err) {
        console.error(`   ❌ Local PostgreSQL connection failed: ${err.message}`);
    } finally {
        await pool.end();
    }

    console.log('\n======================================================');
    console.log('📊 DIAGNOSTIC RESULTS SUMMARY:');
    console.log('======================================================');
    if (supabaseConnected) {
        console.log('👉 PRIMARY STATE: SUCCESS — Using SUPABASE CLOUD (Active)');
    } else if (postgresConnected) {
        console.log('👉 FALLBACK STATE: WARNING — Using LOCAL POSTGRESQL (Active)');
        console.log('   (Supabase credentials missing or invalid, or table not configured)');
    } else {
        console.log('👉 DEMO STATE: CAUTION — Running in IN-MEMORY DEMO MODE (Active)');
        console.log('   (Both Supabase and local PostgreSQL connections failed)');
    }
    console.log('======================================================\n');
}

runDiagnostics();
