const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const { calculateLedger, formatDate } = require('./utils/ledger');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS and parsing JSON bodies with 50MB limits for image/PDF uploads
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static UI assets from public folder
app.use(express.static(path.join(__dirname, 'public')));

// Secure admin session token store (in-memory)
const sessionTokens = new Set();
// SSE clients for capex updates
const capexSseClients = new Set();

// Setup Supabase Storage Bucket dynamically
async function setupSupabaseStorage() {
    const dbStatus = db.getStatus();
    if (dbStatus.dbType === 'supabase') {
        const { createClient } = require('@supabase/supabase-js');
        try {
            console.log('📦 Setting up Supabase Storage Bucket...');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { error } = await supabaseClient.storage.createBucket('quiloo-files', {
                public: true,
                fileSizeLimit: 10485760 // 10MB
            });
            if (error) {
                if (error.message.includes('already exists') || error.message.includes('Duplicate')) {
                    console.log('✅ Supabase Storage bucket "quiloo-files" already exists.');
                } else {
                    console.warn('⚠️  Could not auto-create storage bucket (likely permissions):', error.message);
                }
            } else {
                console.log('🎉 Supabase Storage bucket "quiloo-files" created successfully!');
            }

            // Create invoices bucket
            const { error: invoicesError } = await supabaseClient.storage.createBucket('invoices', {
                public: true,
                fileSizeLimit: 10485760 // 10MB
            });
            if (invoicesError) {
                if (invoicesError.message.includes('already exists') || invoicesError.message.includes('Duplicate')) {
                    console.log('✅ Supabase Storage bucket "invoices" already exists.');
                } else {
                    console.warn('⚠️  Could not auto-create invoices bucket:', invoicesError.message);
                }
            } else {
                console.log('🎉 Supabase Storage bucket "invoices" created successfully!');
            }
        } catch (err) {
            console.warn('⚠️  Storage setup caught error:', err.message);
        }
    }
}

// Initialize Database connection and storage on start
db.initializeDatabase().then(() => {
    setupSupabaseStorage().catch(err => console.error('⚠️  Failed storage setup:', err));
}).catch(err => {
    console.error('⚠️  Failed database pre-initialization:', err);
});

// Middleware to verify Auth Token (supports Supabase JWT, local Postgres tokens, and Mock Demo tokens)
async function verifyAuthToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        return res.status(401).json({ success: false, error: 'Access denied. No authentication token provided.' });
    }
    const token = authHeader.replace('Bearer ', '').trim();

    // Check if token is a demo/mock token
    if (token === 'mock-admin-token') {
        req.user = { id: 'mock-admin-uuid', email: 'admin@demo.local' };
        req.role = 'Admin';
        return next();
    } else if (token === 'mock-user-token') {
        req.user = { id: 'mock-user-uuid', email: 'user@demo.local' };
        req.role = 'Business_User';
        return next();
    }

    const dbStatus = db.getStatus();
    if (dbStatus.dbType === 'supabase') {
        const { createClient } = require('@supabase/supabase-js');
        try {
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data: { user }, error } = await supabaseClient.auth.getUser(token);
            if (error || !user) {
                return res.status(403).json({ success: false, error: 'Session expired or invalid. Please login again.' });
            }
            req.user = user;
            req.role = await db.getProfileRole(user.id);
            return next();
        } catch (err) {
            return res.status(500).json({ success: false, error: 'Token verification failed: ' + err.message });
        }
    } else if (dbStatus.dbType === 'postgres') {
        if (sessionTokens.has(token)) {
            // Find role from memory profiles if seeded, otherwise fallback to admin
            req.user = { id: 'local-session-user', email: 'local@local' };
            const seeded = db.memoryProfiles.find(p => p.id === token);
            req.role = seeded ? seeded.role : 'Admin';
            return next();
        }
        try {
            const role = await db.getProfileRole(token);
            req.user = { id: token, email: 'user@local' };
            req.role = role;
            return next();
        } catch (err) {
            // Fall through
        }
    }

    if (sessionTokens.has(token)) {
        req.user = { id: 'legacy-admin', email: 'admin@local' };
        req.role = 'Admin';
        return next();
    }

    return res.status(403).json({ success: false, error: 'Session expired or invalid.' });
}

// Middleware to restrict access to Admins only
function verifyAdminOnly(req, res, next) {
    verifyAuthToken(req, res, () => {
        if (req.role !== 'Admin') {
            return res.status(403).json({ success: false, error: 'Access denied. Administrative role required.' });
        }
        next();
    });
}

// Endpoint: Database connection status and details
app.get('/api/status', async (req, res) => {
    try {
        const status = await db.verifyTablesExist();
        res.json({
            success: true,
            status: status
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Endpoint: Retrieve all transactions (Investment & Debt - Tab 3)
app.get('/api/transactions', verifyAuthToken, async (req, res) => {
    try {
        const transactions = await db.getTransactions();
        res.json({
            success: true,
            transactions: transactions
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Endpoint: Create a transaction (Admin Only - Tab 3 Write)
app.post('/api/transactions', verifyAdminOnly, async (req, res) => {
    try {
        const { date, amount, type, notes } = req.body;
        
        if (!date || !amount || !type) {
            return res.status(400).json({
                success: false,
                error: 'Fields "date", "amount", and "type" are all required.'
            });
        }

        const newTx = await db.addTransaction({ date, amount, type, notes });
        res.status(201).json({
            success: true,
            transaction: newTx
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Endpoint: Delete a transaction (Admin Only - Tab 3 Write)
app.delete('/api/transactions/:id', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedTx = await db.deleteTransaction(id);
        res.json({
            success: true,
            transaction: deletedTx
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Endpoint: Calculate Ledger (Read-Only context available to all auth users)
app.get('/api/ledger', verifyAuthToken, async (req, res) => {
    try {
        // Parse configurations (load persistent default configs from database first!)
        const dbConfigs = await db.getAdminConfig();
        
        let interestRate = 0.14; // Default to 14%
        if (req.query.interestRate !== undefined && req.query.interestRate !== '') {
            const parsedRate = parseFloat(req.query.interestRate);
            if (!isNaN(parsedRate) && parsedRate >= 0) {
                // If input is e.g. 14, parse to 0.14. If it's e.g. 0.14, maintain 0.14
                // We'll assume if they enter a value > 1 (e.g. 14 for 14%), we divide by 100.
                interestRate = parsedRate > 1 ? parsedRate / 100 : parsedRate;
            }
        } else if (dbConfigs.agreement_interest_rate) {
            const parsedRate = parseFloat(dbConfigs.agreement_interest_rate);
            if (!isNaN(parsedRate) && parsedRate >= 0) {
                interestRate = parsedRate > 1 ? parsedRate / 100 : parsedRate;
            }
        }

        let currentDate = new Date(); // Default is today
        if (req.query.currentDate !== undefined && req.query.currentDate !== '') {
            const parsedDate = new Date(req.query.currentDate);
            if (!isNaN(parsedDate.getTime())) {
                currentDate = parsedDate;
            }
        }

        let agreementEndDate = null;
        if (req.query.agreementEndDate) {
            const parsedDate = new Date(req.query.agreementEndDate);
            if (!isNaN(parsedDate.getTime())) {
                agreementEndDate = parsedDate;
            }
        } else if (dbConfigs.agreement_end_date) {
            const parsedDate = new Date(dbConfigs.agreement_end_date);
            if (!isNaN(parsedDate.getTime())) {
                agreementEndDate = parsedDate;
            }
        }

        let agreementStartDate = dbConfigs.agreement_start_date || null;

        // Fetch transactions from database
        const rawTransactions = await db.getTransactions();

        // Process transaction amounts for ledger input:
        const processedTransactions = rawTransactions.map(tx => {
            const amountVal = parseFloat(tx.amount);
            return {
                date: formatDate(new Date(tx.date)),
                amount: amountVal,
                type: tx.type
            };
        });

        // Run the calculation engine (pass agreementStartDate as 4th param)
        const ledger = calculateLedger(processedTransactions, interestRate, currentDate, agreementStartDate);

        // Compute summaries for direct cards visualization
        let totalDisbursed = 0;
        let totalRepaid = 0;
        let totalInterestPaid = 0;
        
        rawTransactions.forEach(tx => {
            const amountVal = Math.abs(parseFloat(tx.amount));
            if (tx.type === 'disbursement') {
                totalDisbursed += amountVal;
            } else if (tx.type === 'repayment') {
                totalRepaid += amountVal;
            } else if (tx.type === 'interest_payment') {
                totalInterestPaid += amountVal;
            }
        });

        // Last ledger row has active ending states
        const lastRow = ledger.length > 0 ? ledger[ledger.length - 1] : null;
        const currentPrincipal = lastRow ? lastRow.basePrincipal : 0;
        const cumulativeInterest = lastRow ? lastRow.cumulativeInterestAccrued : 0;
        const totalOutstandingLiability = lastRow ? lastRow.totalOutstandingLiability : 0;

        let installmentEstimation = null;
        if (agreementEndDate) {
            const targetDateMidnight = new Date(currentDate);
            targetDateMidnight.setHours(0, 0, 0, 0);
            const agreementMidnight = new Date(agreementEndDate);
            agreementMidnight.setHours(0, 0, 0, 0);

            const remainingDays = Math.ceil((agreementMidnight.getTime() - targetDateMidnight.getTime()) / (1000 * 60 * 60 * 24));
            
            if (remainingDays > 0) {
                const dailyRate = interestRate / 365.25;
                const estimatedFutureInterest = (currentPrincipal * dailyRate * remainingDays) / 2;
                const totalRepaymentRequired = totalOutstandingLiability + estimatedFutureInterest;
                
                const dailyInstallment = totalRepaymentRequired / remainingDays;
                const monthlyEmi = dailyInstallment * (365.25 / 12);

                installmentEstimation = {
                    remainingDays,
                    dailyInstallment: parseFloat(dailyInstallment.toFixed(2)),
                    monthlyEmi: parseFloat(monthlyEmi.toFixed(2)),
                    estimatedFutureInterest: parseFloat(estimatedFutureInterest.toFixed(2)),
                    totalRepaymentRequired: parseFloat(totalRepaymentRequired.toFixed(2)),
                    agreementEndDate: formatDate(agreementEndDate)
                };
            }
        }

        res.json({
            success: true,
            summary: {
                totalDisbursed: parseFloat(totalDisbursed.toFixed(2)),
                totalRepaid: parseFloat((totalRepaid + totalInterestPaid).toFixed(2)),
                totalPrincipalRepaid: parseFloat(totalRepaid.toFixed(2)),
                totalInterestPaid: parseFloat(totalInterestPaid.toFixed(2)),
                currentPrincipal: parseFloat(currentPrincipal.toFixed(2)),
                cumulativeInterest: parseFloat(cumulativeInterest.toFixed(2)),
                totalOutstandingLiability: parseFloat(totalOutstandingLiability.toFixed(2)),
                interestRateLabel: `${(interestRate * 100).toFixed(2)}%`,
                interestRate: interestRate,
                calculationDate: formatDate(currentDate),
                agreementStartDate: agreementStartDate ? formatDate(new Date(agreementStartDate)) : null,
                installmentEstimation
            },
            ledger: ledger
        });

    } catch (err) {
        console.error('Error generating interest ledger:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Fetch Supabase client-side configuration parameters
app.get('/api/auth/config', (req, res) => {
    res.json({
        supabaseUrl: process.env.SUPABASE_URL || null,
        supabaseKey: process.env.SUPABASE_KEY || null,
        dbType: db.getStatus().dbType
    });
});

// Upgraded Login Endpoint (Supports Supabase Auth, local Postgres, and Mock Demo accounts)
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const email = username; // map frontend input field values
        
        // 1. Check Mock logins first for easy offline Demo Mode testing
        if (email === 'admin@demo.local' || (email === 'admin' && password === 'admin123')) {
            const token = 'mock-admin-token';
            sessionTokens.add(token);
            return res.json({ success: true, token, user: { email: 'admin@demo.local', username: 'admin', role: 'Admin' } });
        } else if (email === 'user@demo.local' || (email === 'user' && password === 'user123')) {
            const token = 'mock-user-token';
            sessionTokens.add(token);
            return res.json({ success: true, token, user: { email: 'user@demo.local', username: 'user', role: 'Business_User' } });
        }

        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;

            const role = await db.getProfileRole(data.user.id);
            const userDispName = data.user.user_metadata?.username || email.split('@')[0];

            return res.json({
                success: true,
                token: data.session.access_token,
                user: {
                    id: data.user.id,
                    email: data.user.email,
                    username: userDispName,
                    role: role
                }
            });
        } else if (dbStatus.dbType === 'postgres') {
            // Check local Postgres users using pgcrypto crypt
            const query = `
                SELECT u.id, u.email, p.username, p.role
                FROM auth.users u
                JOIN profiles p ON u.id = p.id
                WHERE u.email = $1 AND u.encrypted_password = crypt($2, u.encrypted_password)
            `;
            const resDb = await db.pool.query(query, [email, password]);
            if (resDb.rowCount === 0) {
                return res.status(400).json({ success: false, error: 'Invalid email or password.' });
            }
            const user = resDb.rows[0];
            const crypto = require('crypto');
            const token = crypto.randomBytes(32).toString('hex');
            sessionTokens.add(token);
            
            // Seed profile details to memory profiles for verification middleware
            db.memoryProfiles.push({ id: token, role: user.role, username: user.username });
            
            return res.json({
                success: true,
                token: token,
                user: {
                    id: user.id,
                    email: user.email,
                    username: user.username,
                    role: user.role
                }
            });
        }

        // Default legacy config table authentication
        const configs = await db.getAdminConfig();
        if (email === configs.admin_username && password === configs.admin_password) {
            const crypto = require('crypto');
            const token = crypto.randomBytes(32).toString('hex');
            sessionTokens.add(token);
            return res.json({ success: true, token, user: { email: configs.admin_email, username: configs.admin_username, role: 'Admin' } });
        }

        return res.status(400).json({ success: false, error: 'Invalid email or password.' });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Legacy backwards compatibility route
app.post('/api/admin/login', async (req, res) => {
    return res.redirect(307, '/api/auth/login');
});

// Change Password (Admin Only)
app.post('/api/admin/change-password', verifyAdminOnly, async (req, res) => {
    try {
        const { newPassword } = req.body;
        if (!newPassword || newPassword.trim().length < 6) {
            return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
        }
        await db.updateAdminConfig('admin_password', newPassword.trim());
        res.json({ success: true, message: 'Password updated successfully!' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Forgot Admin Password
app.post('/api/admin/forgot-password', async (req, res) => {
    try {
        const configs = await db.getAdminConfig();
        const email = configs.admin_email || 'rohit04bl@iimklive.com';
        
        const crypto = require('crypto');
        const newUsername = 'admin_' + crypto.randomBytes(3).toString('hex');
        const newPassword = crypto.randomBytes(5).toString('hex');
        
        await db.updateAdminConfig('admin_username', newUsername);
        await db.updateAdminConfig('admin_password', newPassword);
        
        console.log('\n======================================================');
        console.log('🔑 ADMINISTRATIVE CREDENTIALS RESET INITIATED!');
        console.log('======================================================');
        console.log(`- New Username: ${newUsername}`);
        console.log(`- New Password: ${newPassword}`);
        console.log(`- Recipient Email: ${email}`);
        console.log('======================================================\n');
        
        let emailSent = false;
        let emailError = null;
        
        if (process.env.SMTP_USER && process.env.SMTP_PASS) {
            try {
                const nodemailer = require('nodemailer');
                const transporter = nodemailer.createTransport({
                    host: process.env.SMTP_HOST || 'smtp.gmail.com',
                    port: parseInt(process.env.SMTP_PORT || '587'),
                    secure: process.env.SMTP_PORT === '465',
                    auth: {
                        user: process.env.SMTP_USER,
                        pass: process.env.SMTP_PASS
                    }
                });
                
                await transporter.sendMail({
                    from: `"Quiloo Security" <${process.env.SMTP_USER}>`,
                    to: email,
                    subject: '🔑 Quiloo Administrative Credentials Reset',
                    html: `
                        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #0b0d10; color: #e2e8f0; border-radius: 12px; max-width: 500px; border: 1px solid rgba(255,255,255,0.08);">
                            <h2 style="color: #8b5cf6; margin-bottom: 20px;">Quiloo Admin Reset</h2>
                            <p style="color: #94a3b8; line-height: 1.5;">As requested, your administrative access credentials have been reset. Please use the temporary details below to log in:</p>
                            <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); padding: 15px; border-radius: 8px; font-family: monospace; font-size: 1.1rem; margin: 20px 0; line-height: 1.6;">
                                <strong style="color: #6366f1;">Username:</strong> ${newUsername}<br>
                                <strong style="color: #6366f1;">Password:</strong> ${newPassword}
                            </div>
                            <p style="font-size: 0.85rem; color: #64748b;">For security, please log in immediately and update your password under your administrator dashboard tab.</p>
                        </div>
                    `
                });
                emailSent = true;
            } catch (e) {
                emailError = e.message;
            }
        } else {
            emailError = 'SMTP credentials not configured in .env';
        }
        
        res.json({
            success: true,
            emailSent,
            emailError,
            recipientEmail: email,
            credentials: process.env.NODE_ENV !== 'production' ? { username: newUsername, password: newPassword } : null
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Fetch Administrative Configurations (Public)
app.get('/api/admin/config', async (req, res) => {
    try {
        const config = await db.getAdminConfig();
        const publicConfig = {
            agreement_start_date: config.agreement_start_date || '',
            agreement_end_date: config.agreement_end_date || '',
            agreement_interest_rate: config.agreement_interest_rate || '14'
        };
        res.json({ success: true, config: publicConfig });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Update Administrative Configurations (Admin Only)
app.post('/api/admin/config', verifyAdminOnly, async (req, res) => {
    try {
        const { start_date, end_date, interest_rate } = req.body;
        await db.updateAdminConfig('agreement_start_date', start_date || '');
        await db.updateAdminConfig('agreement_end_date', end_date || '');
        await db.updateAdminConfig('agreement_interest_rate', interest_rate || '14');
        res.json({ success: true, message: 'Agreement settings updated persistently!' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Retrieve Uploaded Documents List (Auth Only)
app.get('/api/documents', verifyAuthToken, async (req, res) => {
    try {
        const docs = await db.getDocuments();
        res.json({ success: true, documents: docs });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Upload a Document to Storage & Metadata DB (Admin Only)
app.post('/api/documents/upload', verifyAdminOnly, async (req, res) => {
    try {
        const { filename, fileData, category } = req.body;
        if (!filename || !fileData) {
            return res.status(400).json({ success: false, error: 'Filename and fileData base64 payload are required.' });
        }

        const fileBuffer = Buffer.from(fileData, 'base64');
        const ext = path.extname(filename).toLowerCase();
        
        let contentType = 'application/octet-stream';
        if (ext === '.pdf') contentType = 'application/pdf';
        else if (ext === '.png') contentType = 'image/png';
        else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
        else if (ext === '.txt') contentType = 'text/plain';

        const dbStatus = db.getStatus();
        let fileUrl = '';
        let filePath = `vault/${Date.now()}_${filename}`;

        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            
            const { error } = await supabaseClient.storage
                .from('quiloo-files')
                .upload(filePath, fileBuffer, {
                    contentType,
                    upsert: true
                });
                
            if (error) throw error;
            
            const { data: urlData } = supabaseClient.storage
                .from('quiloo-files')
                .getPublicUrl(filePath);
                
            fileUrl = urlData.publicUrl;
        } else {
            const fs = require('fs');
            const uploadsDir = path.join(__dirname, 'public', 'uploads');
            if (!fs.existsSync(uploadsDir)) {
                fs.mkdirSync(uploadsDir, { recursive: true });
            }
            filePath = `uploads/${Date.now()}_${filename}`;
            fs.writeFileSync(path.join(__dirname, 'public', filePath), fileBuffer);
            fileUrl = `/${filePath}`;
        }

        const savedDoc = await db.addDocument({ filename, file_path: filePath, file_url: fileUrl, category });
        res.json({ success: true, document: savedDoc });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Delete a Document (Admin Only)
app.delete('/api/documents/:id', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedDoc = await db.deleteDocument(id);

        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            await supabaseClient.storage
                .from('quiloo-files')
                .remove([deletedDoc.file_path]);
        } else {
            const fs = require('fs');
            const localPath = path.join(__dirname, 'public', deletedDoc.file_path);
            if (fs.existsSync(localPath)) {
                fs.unlinkSync(localPath);
            }
        }

        res.json({ success: true, message: 'Document deleted successfully!', document: deletedDoc });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- NEW MULTI-ROLE TAB API ENDPOINTS ---

// Tab 1: Daily Operations GET
app.get('/api/daily-operations', verifyAuthToken, async (req, res) => {
    try {
        const ops = await db.getDailyOperations();
        res.json({ success: true, daily_operations: ops });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Tab 1: Daily Operations POST
app.post('/api/daily-operations', verifyAuthToken, async (req, res) => {
    try {
        const { date, eggs_collected, feed_consumed_kg, eggs_sold, revenue, notes } = req.body;
        const op = await db.addDailyOperation({ date, eggs_collected, feed_consumed_kg, eggs_sold, revenue, notes });
        res.status(201).json({ success: true, daily_operation: op });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Tab 1: Daily Operations DELETE (Admin Only)
app.delete('/api/daily-operations/:id', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedOp = await db.deleteDailyOperation(id);
        res.json({ success: true, daily_operation: deletedOp });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Tab 2: Capital Expenditure & Invoices GET
app.get('/api/capex-invoices', verifyAuthToken, async (req, res) => {
    try {
        const invoices = await db.getCapexInvoices();
        res.json({ success: true, capex_invoices: invoices });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Tab 2: Capital Expenditure & Invoices POST
app.post('/api/capex-invoices', verifyAuthToken, async (req, res) => {
    try {
        const { date, item_name, amount, invoice_number, category, notes } = req.body;
        const invoice = await db.addCapexInvoice({ date, item_name, amount, invoice_number, category, notes });
        res.status(201).json({ success: true, capex_invoice: invoice });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// Tab 2: Capital Expenditure & Invoices DELETE (Admin Only)
app.delete('/api/capex-invoices/:id', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedInvoice = await db.deleteCapexInvoice(id);
        res.json({ success: true, capex_invoice: deletedInvoice });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// --- ADMIN USER MANAGEMENT ENDPOINTS ---

// Admin: Get All Users List
app.get('/api/admin/users', verifyAdminOnly, async (req, res) => {
    try {
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data, error } = await supabaseClient.from('profiles').select('*').order('created_at', { ascending: false });
            if (error) throw error;
            return res.json({ success: true, users: data });
        } else if (dbStatus.dbType === 'postgres') {
            const resDb = await db.pool.query('SELECT * FROM profiles ORDER BY created_at DESC');
            return res.json({ success: true, users: resDb.rows });
        }
        // Fallback for memory/demo mode
        return res.json({ success: true, users: db.memoryProfiles });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: Create User
app.post('/api/admin/users/create', verifyAdminOnly, async (req, res) => {
    try {
        const { email, password, role, username } = req.body;
        if (!email || !password || !role || !username) {
            return res.status(400).json({ success: false, error: 'All fields (email, password, role, username) are required.' });
        }

        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            
            // Standard Auth Admin API creation
            const { data, error } = await supabaseClient.auth.admin.createUser({
                email,
                password,
                email_confirm: true,
                user_metadata: { username, role }
            });
            if (error) throw error;
            
            const userId = data.user.id;
            // Force create public profile record
            const { error: profError } = await supabaseClient.from('profiles').upsert([{ id: userId, username, role, updated_at: new Date() }]);
            if (profError) console.warn('Sync warning on profile creation:', profError.message);
            
            return res.json({ success: true, user: { id: userId, email, username, role } });
        } else if (dbStatus.dbType === 'postgres') {
            // Local Postgres user creation using crypt
            const crypto = require('crypto');
            const uuid = crypto.randomUUID();
            
            const query = `
                INSERT INTO auth.users (id, email, encrypted_password, raw_user_meta_data)
                VALUES ($1, $2, crypt($3, gen_salt('bf')), $4)
                RETURNING id
            `;
            const meta = JSON.stringify({ username, role });
            const resDb = await db.pool.query(query, [uuid, email, password, meta]);
            const userId = resDb.rows[0].id;
            
            await db.pool.query(`
                INSERT INTO profiles (id, username, role)
                VALUES ($1, $2, $3)
            `, [userId, username, role]);
            
            return res.json({ success: true, user: { id: userId, email, username, role } });
        }

        // Demo Mode Fallback
        const mockId = 'mock-' + Math.random().toString(36).substr(2, 9);
        const newUser = { id: mockId, username, role, email, created_at: new Date(), updated_at: new Date() };
        db.memoryProfiles.push(newUser);
        return res.json({ success: true, user: newUser });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: Reset Password
app.post('/api/admin/users/reset-password', verifyAdminOnly, async (req, res) => {
    try {
        const { userId, newPassword } = req.body;
        if (!userId || !newPassword) {
            return res.status(400).json({ success: false, error: 'userId and newPassword are required.' });
        }

        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { error } = await supabaseClient.auth.admin.updateUserById(userId, {
                password: newPassword
            });
            if (error) throw error;
            return res.json({ success: true, message: 'Password reset successfully!' });
        } else if (dbStatus.dbType === 'postgres') {
            const query = `
                UPDATE auth.users
                SET encrypted_password = crypt($1, gen_salt('bf')), updated_at = now()
                WHERE id = $2
            `;
            await db.pool.query(query, [newPassword, userId]);
            return res.json({ success: true, message: 'Password reset successfully!' });
        }

        return res.json({ success: true, message: 'Password reset successfully! (Demo Mode)' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: Delete User
app.delete('/api/admin/users/:id', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { error } = await supabaseClient.auth.admin.deleteUser(id);
            if (error) throw error;
            await supabaseClient.from('profiles').delete().eq('id', id);
            return res.json({ success: true, message: 'User deleted successfully!' });
        } else if (dbStatus.dbType === 'postgres') {
            await db.pool.query('DELETE FROM auth.users WHERE id = $1', [id]);
            await db.pool.query('DELETE FROM profiles WHERE id = $1', [id]);
            return res.json({ success: true, message: 'User deleted successfully!' });
        }

        // Demo Mode Fallback
        const idx = db.memoryProfiles.findIndex(u => u.id === id);
        if (idx !== -1) {
            db.memoryProfiles.splice(idx, 1);
        }
        return res.json({ success: true, message: 'User deleted successfully!' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- SHOPS API ENDPOINTS ---

// GET /api/shops
app.get('/api/shops', verifyAuthToken, async (req, res) => {
    try {
        const shops = await db.getShops();
        res.json({ success: true, shops });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/shops
app.post('/api/shops', verifyAuthToken, async (req, res) => {
    try {
        const { name, type, custom_egg_rate, phone, status } = req.body;
        const newShop = await db.addShop({
            name,
            type,
            custom_egg_rate,
            phone,
            status,
            userId: req.user.id
        });
        res.status(201).json({ success: true, shop: newShop });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// PUT /api/shops/:id
app.put('/api/shops/:id', verifyAuthToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { name, type, custom_egg_rate, phone, status } = req.body;

        // Security check: Only Admin or Owner can edit
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data: shop } = await supabaseClient.from('shops').select('user_id').eq('id', id).single();
            if (shop && shop.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        } else if (dbStatus.dbType === 'postgres') {
            const resDb = await db.pool.query('SELECT user_id FROM shops WHERE id = $1', [id]);
            if (resDb.rowCount > 0 && resDb.rows[0].user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        } else {
            const shop = db.memoryShops.find(s => s.id === parseInt(id));
            if (shop && shop.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        }

        const updatedShop = await db.updateShop(id, { name, type, custom_egg_rate, phone, status, userId: req.user.id });
        res.json({ success: true, shop: updatedShop });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// DELETE /api/shops/:id
app.delete('/api/shops/:id', verifyAuthToken, async (req, res) => {
    try {
        const { id } = req.params;

        // Security check: Only Admin or Owner can delete
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data: shop } = await supabaseClient.from('shops').select('user_id').eq('id', id).single();
            if (shop && shop.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        } else if (dbStatus.dbType === 'postgres') {
            const resDb = await db.pool.query('SELECT user_id FROM shops WHERE id = $1', [id]);
            if (resDb.rowCount > 0 && resDb.rows[0].user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        } else {
            const shop = db.memoryShops.find(s => s.id === parseInt(id));
            if (shop && shop.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this shop profile.' });
            }
        }

        const deletedShop = await db.deleteShop(id);
        res.json({ success: true, shop: deletedShop });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// --- DAILY EGG SALES API ENDPOINTS ---

// GET /api/daily-egg-sales
app.get('/api/daily-egg-sales', verifyAuthToken, async (req, res) => {
    try {
        const sales = await db.getEggSales();
        res.json({ success: true, daily_egg_sales: sales });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/daily-egg-sales
app.post('/api/daily-egg-sales', verifyAuthToken, async (req, res) => {
    try {
        const { date, shop_id, eggs_sold, rate_applied, total_revenue, wholesale_buyout, wholesale_cost, notes } = req.body;
        const newSale = await db.addEggSale({
            date,
            shop_id,
            eggs_sold,
            rate_applied,
            total_revenue,
            wholesale_buyout,
            wholesale_cost,
            notes,
            userId: req.user.id
        });
        res.status(201).json({ success: true, daily_egg_sale: newSale });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// DELETE /api/daily-egg-sales/:id
app.delete('/api/daily-egg-sales/:id', verifyAuthToken, async (req, res) => {
    try {
        const { id } = req.params;

        // Security check
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data: sale } = await supabaseClient.from('daily_egg_sales').select('user_id').eq('id', id).single();
            if (sale && sale.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this sales record.' });
            }
        } else if (dbStatus.dbType === 'postgres') {
            const resDb = await db.pool.query('SELECT user_id FROM daily_egg_sales WHERE id = $1', [id]);
            if (resDb.rowCount > 0 && resDb.rows[0].user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this sales record.' });
            }
        } else {
            const sale = db.memoryEggSales.find(s => s.id === parseInt(id));
            if (sale && sale.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this sales record.' });
            }
        }

        const deletedSale = await db.deleteEggSale(id);
        res.json({ success: true, daily_egg_sale: deletedSale });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// --- DAILY OPEX API ENDPOINTS ---

// GET /api/daily-opex
app.get('/api/daily-opex', verifyAuthToken, async (req, res) => {
    try {
        const opex = await db.getDailyOpex();
        res.json({ success: true, daily_opex: opex });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/daily-opex
app.post('/api/daily-opex', verifyAuthToken, async (req, res) => {
    try {
        const { date, category, amount, description } = req.body;
        const newOpex = await db.addDailyOpex({
            date,
            category,
            amount,
            description,
            userId: req.user.id
        });
        res.status(201).json({ success: true, daily_opex: newOpex });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// DELETE /api/daily-opex/:id
app.delete('/api/daily-opex/:id', verifyAuthToken, async (req, res) => {
    try {
        const { id } = req.params;

        // Security check
        const dbStatus = db.getStatus();
        if (dbStatus.dbType === 'supabase') {
            const { createClient } = require('@supabase/supabase-js');
            const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
            const { data: opex } = await supabaseClient.from('daily_opex').select('user_id').eq('id', id).single();
            if (opex && opex.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this opex record.' });
            }
        } else if (dbStatus.dbType === 'postgres') {
            const resDb = await db.pool.query('SELECT user_id FROM daily_opex WHERE id = $1', [id]);
            if (resDb.rowCount > 0 && resDb.rows[0].user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this opex record.' });
            }
        } else {
            const opex = db.memoryDailyOpex.find(o => o.id === parseInt(id));
            if (opex && opex.user_id !== req.user.id && req.role !== 'Admin') {
                return res.status(403).json({ success: false, error: 'Access denied. You do not own this opex record.' });
            }
        }

        const deletedOpex = await db.deleteDailyOpex(id);
        res.json({ success: true, daily_opex: deletedOpex });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// --- CAPEX LEDGER API ENDPOINTS (MAKER-CHECKER) ---

// Real-Time SSE Stream for capex status changes
app.get('/api/capex-ledger/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders(); // Establish stream link immediately

    capexSseClients.add(res);

    req.on('close', () => {
        capexSseClients.delete(res);
    });
});

function broadcastCapexUpdate(payload) {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of capexSseClients) {
        client.write(data);
    }
}

// GET all capex ledger entries
app.get('/api/capex-ledger', verifyAuthToken, async (req, res) => {
    try {
        const ledger = await db.getCapexLedger();
        res.json({ success: true, capex_ledger: ledger });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST new capex ledger entry (Maker)
app.post('/api/capex-ledger', verifyAuthToken, async (req, res) => {
    try {
        const { date, category, amount, bill_not_present, maker_comments, filename, fileData } = req.body;
        
        if (!date || !category || isNaN(parseFloat(amount))) {
            return res.status(400).json({ success: false, error: 'Date, Category, and Amount are required.' });
        }

        if (bill_not_present && (!maker_comments || maker_comments.trim() === '')) {
            return res.status(400).json({ success: false, error: 'Comments are strictly mandatory when bill/invoice is not present.' });
        }

        if (!bill_not_present && (!filename || !fileData)) {
            return res.status(400).json({ success: false, error: 'Invoice file upload is mandatory when bill is present.' });
        }

        let fileUrl = null;
        if (!bill_not_present && filename && fileData) {
            const fileBuffer = Buffer.from(fileData, 'base64');
            const ext = path.extname(filename).toLowerCase();
            let contentType = 'application/octet-stream';
            if (ext === '.pdf') contentType = 'application/pdf';
            else if (ext === '.png') contentType = 'image/png';
            else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
            
            const dbStatus = db.getStatus();
            let filePath = `invoices/${Date.now()}_${filename}`;

            if (dbStatus.dbType === 'supabase') {
                const { createClient } = require('@supabase/supabase-js');
                const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
                const { error } = await supabaseClient.storage
                    .from('invoices')
                    .upload(filePath, fileBuffer, { contentType, upsert: true });
                if (error) throw error;
                const { data: urlData } = supabaseClient.storage.from('invoices').getPublicUrl(filePath);
                fileUrl = urlData.publicUrl;
            } else {
                const fs = require('fs');
                const uploadsDir = path.join(__dirname, 'public', 'uploads');
                if (!fs.existsSync(uploadsDir)) {
                    fs.mkdirSync(uploadsDir, { recursive: true });
                }
                filePath = `uploads/${Date.now()}_${filename}`;
                fs.writeFileSync(path.join(__dirname, 'public', filePath), fileBuffer);
                fileUrl = `/${filePath}`;
            }
        }

        const newRecord = await db.addCapexLedger({
            date,
            category,
            amount,
            file_url: fileUrl,
            bill_not_present: !!bill_not_present,
            maker_comments,
            created_by: req.user.id
        });

        // Broadcast addition to SSE clients
        broadcastCapexUpdate({ type: 'add', record: newRecord });

        res.status(201).json({ success: true, capex_ledger: newRecord });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// POST Admin Approval / Rejection (Checker)
app.post('/api/capex-ledger/:id/verify', verifyAdminOnly, async (req, res) => {
    try {
        const { id } = req.params;
        const { workflow_status } = req.body;

        if (!['Approved', 'Rejected'].includes(workflow_status)) {
            return res.status(400).json({ success: false, error: 'Invalid workflow status.' });
        }

        const updatedRecord = await db.verifyCapexLedger(id, {
            workflow_status,
            verified_by: req.user.id
        });

        // Broadcast verification update to SSE clients
        broadcastCapexUpdate({
            type: 'update',
            id: updatedRecord.id,
            workflow_status: updatedRecord.workflow_status,
            verified_by: updatedRecord.verified_by,
            verified_at: updatedRecord.verified_at
        });

        res.json({ success: true, capex_ledger: updatedRecord });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// DELETE a capex entry (Admin Only)
app.delete('/api/capex-ledger/:id', verifyAuthToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (req.role !== 'Admin') {
            return res.status(403).json({ success: false, error: 'Access denied. Only administrators can delete capex entries.' });
        }

        const deletedRecord = await db.deleteCapexLedger(id);
        
        // Broadcast deletion to SSE clients
        broadcastCapexUpdate({ type: 'delete', id });

        res.json({ success: true, capex_ledger: deletedRecord });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// --- FINANCIAL MASTER REPORTS API ENDPOINT ---
app.get('/api/reports/financials', verifyAuthToken, async (req, res) => {
    try {
        const startDateStr = req.query.startDate;
        const endDateStr = req.query.endDate;

        if (!startDateStr || !endDateStr) {
            return res.status(400).json({ success: false, error: 'startDate and endDate filters are required.' });
        }

        const startDate = new Date(startDateStr);
        const endDate = new Date(endDateStr);

        if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
            return res.status(400).json({ success: false, error: 'Invalid startDate or endDate format.' });
        }

        // Fetch datasets
        const dailySales = await db.getEggSales();
        const dailyOpex = await db.getDailyOpex();
        const capexLedger = await db.getCapexLedger();
        const legacyOps = await db.getDailyOperations();

        // 1. Calculate P&L values during date range
        let grossRevenue = 0;
        let opexFeed = 0;
        let opexTravel = 0;
        let opexLease = 0;
        let opexRent = 0;
        let opexMisc = 0;
        let wholesaleFlipsCost = 0;

        dailySales.forEach(sale => {
            const saleDate = new Date(sale.date);
            if (saleDate >= startDate && saleDate <= endDate) {
                grossRevenue += parseFloat(sale.total_revenue || 0);
                if (sale.wholesale_buyout) {
                    wholesaleFlipsCost += parseFloat(sale.wholesale_cost || 0);
                }
            }
        });

        dailyOpex.forEach(op => {
            const opDate = new Date(op.date);
            if (opDate >= startDate && opDate <= endDate) {
                const amt = parseFloat(op.amount || 0);
                if (op.category === 'Feed') opexFeed += amt;
                else if (op.category === 'Travel') opexTravel += amt;
                else if (op.category === 'Land Lease') opexLease += amt;
                else if (op.category === 'House Rent Storage') opexRent += amt;
                else if (op.category === 'Miscellaneous') opexMisc += amt;
            }
        });

        // 2. Fetch Tab 3 ledger interest accrued in the date range
        const dbConfigs = await db.getAdminConfig();
        let interestRate = 0.14;
        if (dbConfigs.agreement_interest_rate) {
            const parsedRate = parseFloat(dbConfigs.agreement_interest_rate);
            if (!isNaN(parsedRate)) {
                interestRate = parsedRate > 1 ? parsedRate / 100 : parsedRate;
            }
        }
        let agreementStartDate = dbConfigs.agreement_start_date || null;
        const rawTransactions = await db.getTransactions();
        const processedTransactions = rawTransactions.map(tx => {
            return {
                date: formatDate(new Date(tx.date)),
                amount: parseFloat(tx.amount),
                type: tx.type
            };
        });

        // Run ledger calculation up to endDate
        const { calculateLedger } = require('./utils/ledger');
        const fullLedger = calculateLedger(processedTransactions, interestRate, endDate, agreementStartDate);

        // Sum simple interest accrued in the range [startDate, endDate]
        let accruedInterestRange = 0;
        fullLedger.forEach(row => {
            const rowDate = new Date(row.date);
            if (rowDate >= startDate && rowDate <= endDate) {
                accruedInterestRange += row.dailyInterestAccrued;
            }
        });

        const totalOpex = opexFeed + opexTravel + opexLease + opexRent + opexMisc + wholesaleFlipsCost + accruedInterestRange;
        const netProfit = grossRevenue - totalOpex;

        // 3. Calculate Assets and Liabilities "As of" endDate
        
        // 3a. Cash Inflows Accumulated (Cash Balance)
        // Cash Balance = Cumulative Revenue + Disbursements - Opex - Capex - Repayments - Interest Payments
        let cumRevenue = 0;
        let cumWholesaleCost = 0;
        dailySales.forEach(sale => {
            if (new Date(sale.date) <= endDate) {
                cumRevenue += parseFloat(sale.total_revenue || 0);
                if (sale.wholesale_buyout) {
                    cumWholesaleCost += parseFloat(sale.wholesale_cost || 0);
                }
            }
        });

        let cumOpex = 0;
        dailyOpex.forEach(op => {
            if (new Date(op.date) <= endDate) {
                cumOpex += parseFloat(op.amount || 0);
            }
        });
        cumOpex += cumWholesaleCost;

        let cumCapexApproved = 0;
        let cumCapexMiscApproved = 0;
        capexLedger.forEach(cap => {
            if (cap.workflow_status === 'Approved' && new Date(cap.date) <= endDate) {
                const amt = parseFloat(cap.amount || 0);
                if (cap.category === 'Miscellaneous') {
                    cumCapexMiscApproved += amt;
                } else {
                    cumCapexApproved += amt;
                }
            }
        });

        let cumDisbursements = 0;
        let cumRepayments = 0;
        let cumInterestPayments = 0;
        rawTransactions.forEach(tx => {
            if (new Date(tx.date) <= endDate) {
                const amt = parseFloat(tx.amount || 0);
                if (tx.type === 'disbursement') cumDisbursements += amt;
                else if (tx.type === 'repayment') cumRepayments += amt;
                else if (tx.type === 'interest_payment') cumInterestPayments += amt;
            }
        });

        const cashBalance = (cumRevenue + cumDisbursements) - (cumOpex + cumCapexApproved + cumCapexMiscApproved + cumRepayments + cumInterestPayments);

        // 3b. Inventory Value (Quails + Eggs)
        let totalEggsCollected = 0;
        legacyOps.forEach(op => {
            if (new Date(op.date) <= endDate) {
                totalEggsCollected += parseInt(op.eggs_collected || 0);
            }
        });

        let totalEggsSold = 0;
        dailySales.forEach(sale => {
            if (new Date(sale.date) <= endDate) {
                totalEggsSold += parseInt(sale.eggs_sold || 0);
            }
        });

        const remainingEggs = Math.max(0, totalEggsCollected - totalEggsSold);
        let avgEggPrice = 4.50;
        const validSales = dailySales.filter(s => parseFloat(s.rate_applied) > 0);
        if (validSales.length > 0) {
            avgEggPrice = validSales.reduce((sum, s) => sum + parseFloat(s.rate_applied), 0) / validSales.length;
        }
        const eggInventoryValue = remainingEggs * avgEggPrice;
        const quailStockValue = 50000.00; // Constant baseline valuation of quail stock

        // 3c. Liabilities as of endDate (from calculated ledger)
        const lastRow = fullLedger.length > 0 ? fullLedger[fullLedger.length - 1] : null;
        const remainingPrincipal = lastRow ? lastRow.basePrincipal : 0;
        const cumulativeInterestAccrued = lastRow ? lastRow.cumulativeInterestAccrued : 0;

        res.json({
            success: true,
            pnl: {
                grossRevenue: parseFloat(grossRevenue.toFixed(2)),
                feed: parseFloat(opexFeed.toFixed(2)),
                travel: parseFloat(opexTravel.toFixed(2)),
                lease: parseFloat(opexLease.toFixed(2)),
                rent: parseFloat(opexRent.toFixed(2)),
                interestAccrued: parseFloat(accruedInterestRange.toFixed(2)),
                misc: parseFloat(opexMisc.toFixed(2)),
                wholesaleFlipsCost: parseFloat(wholesaleFlipsCost.toFixed(2)),
                totalOpex: parseFloat(totalOpex.toFixed(2)),
                netProfit: parseFloat(netProfit.toFixed(2))
            },
            assetsLiabilities: {
                cashBalance: parseFloat(cashBalance.toFixed(2)),
                quailStock: parseFloat(quailStockValue.toFixed(2)),
                eggInventory: parseFloat(eggInventoryValue.toFixed(2)),
                equipmentAssets: parseFloat(cumCapexApproved.toFixed(2)),
                miscAssets: parseFloat(cumCapexMiscApproved.toFixed(2)), // Miscellaneous Capex isolated under Assets
                remainingPrincipal: parseFloat(remainingPrincipal.toFixed(2)),
                accruedInterest: parseFloat(cumulativeInterestAccrued.toFixed(2)),
                miscLiabilities: 0.00 // Standardized baseline
            }
        });
    } catch (err) {
        console.error('Error generating master reports:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Serve frontend SPA fallback for direct navigation
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Custom Error Handling Middleware to catch body-parser errors and unhandled exceptions
app.use((err, req, res, next) => {
    console.error('❌ Unhandled Server Error:', err);
    
    // Check if error is from body-parser (like PayloadTooLargeError)
    if (err.type === 'entity.too.large' || err.status === 413) {
        return res.status(413).json({
            success: false,
            error: 'File is too large! Maximum allowed upload size is 35MB.'
        });
    }
    
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            success: false,
            error: 'Invalid JSON payload received.'
        });
    }
    
    res.status(err.status || 500).json({
        success: false,
        error: err.message || 'An unexpected internal server error occurred.'
    });
});

// Start Express web server
app.listen(PORT, () => {
    console.log(`🚀 Quiloo server running at: http://localhost:${PORT}`);
});
