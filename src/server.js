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

// Middleware to verify Admin Authorization Token
function verifyAdminToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        return res.status(401).json({ success: false, error: 'Access denied. No authentication token provided.' });
    }
    const token = authHeader.replace('Bearer ', '').trim();
    if (!sessionTokens.has(token)) {
        return res.status(403).json({ success: false, error: 'Session expired or invalid. Please login again.' });
    }
    next();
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

// Endpoint: Retrieve all transactions
app.get('/api/transactions', async (req, res) => {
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

// Endpoint: Create a transaction
app.post('/api/transactions', async (req, res) => {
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

// Endpoint: Delete a transaction
app.delete('/api/transactions/:id', async (req, res) => {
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

// Endpoint: Calculate Ledger
app.get('/api/ledger', async (req, res) => {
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

// --- NEW ADMINISTRATIVE REST API ENDPOINTS ---

// Admin Login
app.post('/api/admin/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const configs = await db.getAdminConfig();
        
        if (username === configs.admin_username && password === configs.admin_password) {
            const crypto = require('crypto');
            const token = crypto.randomBytes(32).toString('hex');
            sessionTokens.add(token);
            res.json({ success: true, token });
        } else {
            res.status(400).json({ success: false, error: 'Invalid username or password.' });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Change Admin Password (Admin Only)
app.post('/api/admin/change-password', verifyAdminToken, async (req, res) => {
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
app.post('/api/admin/config', verifyAdminToken, async (req, res) => {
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

// Retrieve Uploaded Documents List (Public)
app.get('/api/documents', async (req, res) => {
    try {
        const docs = await db.getDocuments();
        res.json({ success: true, documents: docs });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Upload a Document to Storage & Metadata DB (Admin Only)
app.post('/api/documents/upload', verifyAdminToken, async (req, res) => {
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
app.delete('/api/documents/:id', verifyAdminToken, async (req, res) => {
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
