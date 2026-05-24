const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const { calculateLedger, formatDate } = require('./utils/ledger');

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS and parsing JSON bodies
app.use(cors());
app.use(express.json());

// Serve static UI assets from public folder
app.use(express.static(path.join(__dirname, 'public')));

// Initialize Database connection on start
db.initializeDatabase().catch(err => {
    console.error('⚠️  Failed database pre-initialization:', err);
});

// Endpoint: Database connection status and details
app.get('/api/status', (req, res) => {
    try {
        const status = db.getStatus();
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
        res.status(210).json({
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
        // Parse configurations
        let interestRate = 0.14; // Default to 14%
        if (req.query.interestRate !== undefined) {
            const parsedRate = parseFloat(req.query.interestRate);
            if (!isNaN(parsedRate) && parsedRate >= 0) {
                // If input is e.g. 14, parse to 0.14. If it's e.g. 0.14, maintain 0.14
                // We'll assume if they enter a value > 1 (e.g. 14 for 14%), we divide by 100.
                interestRate = parsedRate > 1 ? parsedRate / 100 : parsedRate;
            }
        }

        let currentDate = new Date(); // Default is today
        if (req.query.currentDate !== undefined) {
            const parsedDate = new Date(req.query.currentDate);
            if (!isNaN(parsedDate.getTime())) {
                currentDate = parsedDate;
            }
        }

        // Fetch transactions from database
        const rawTransactions = await db.getTransactions();

        // Process transaction amounts for ledger input:
        // disbursements are positive, repayments are negative.
        const processedTransactions = rawTransactions.map(tx => {
            const amountVal = parseFloat(tx.amount);
            return {
                date: formatDate(new Date(tx.date)),
                amount: tx.type === 'repayment' ? -Math.abs(amountVal) : Math.abs(amountVal),
                type: tx.type
            };
        });

        // Run the calculation engine
        const ledger = calculateLedger(processedTransactions, interestRate, currentDate);

        // Compute summaries for direct cards visualization
        let totalDisbursed = 0;
        let totalRepaid = 0;
        
        rawTransactions.forEach(tx => {
            const amountVal = Math.abs(parseFloat(tx.amount));
            if (tx.type === 'disbursement') {
                totalDisbursed += amountVal;
            } else if (tx.type === 'repayment') {
                totalRepaid += amountVal;
            }
        });

        // Last ledger row has active ending states
        const lastRow = ledger.length > 0 ? ledger[ledger.length - 1] : null;
        const currentPrincipal = lastRow ? lastRow.basePrincipal : 0;
        const cumulativeInterest = lastRow ? lastRow.cumulativeInterestAccrued : 0;
        const totalOutstandingLiability = lastRow ? lastRow.totalOutstandingLiability : 0;

        res.json({
            success: true,
            summary: {
                totalDisbursed: parseFloat(totalDisbursed.toFixed(2)),
                totalRepaid: parseFloat(totalRepaid.toFixed(2)),
                currentPrincipal: parseFloat(currentPrincipal.toFixed(2)),
                cumulativeInterest: parseFloat(cumulativeInterest.toFixed(2)),
                totalOutstandingLiability: parseFloat(totalOutstandingLiability.toFixed(2)),
                interestRateLabel: `${(interestRate * 100).toFixed(2)}%`,
                interestRate: interestRate,
                calculationDate: formatDate(currentDate)
            },
            ledger: ledger
        });

    } catch (err) {
        console.error('Error generating interest ledger:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Serve frontend SPA fallback for direct navigation
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Express web server
app.listen(PORT, () => {
    console.log(`🚀 Eggtracker server running at: http://localhost:${PORT}`);
});
