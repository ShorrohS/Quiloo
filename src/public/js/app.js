/* ==========================================================================
   EGGTRACKER FRONT-END CORE INTERACTION ENGINE
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {

    // --- STATE VARIABLES ---
    let ledgerChart = null;
    const currencyFormatter = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    // --- DOM ELEMENT CACHING ---
    const dbBadge = document.getElementById('db-status-badge');
    const dbAlertBanner = document.getElementById('db-alert-banner');

    // Controls
    const interestInput = document.getElementById('interest-rate-input');
    const targetDateInput = document.getElementById('calculation-date-input');
    const agreementDateInput = document.getElementById('agreement-date-input');
    const btnRecalculate = document.getElementById('btn-recalculate');

    // KPI Cards
    const kpiDisbursed = document.getElementById('kpi-total-disbursed');
    const kpiRepaid = document.getElementById('kpi-total-repaid');
    const kpiPrincipal = document.getElementById('kpi-current-principal');
    const kpiInterest = document.getElementById('kpi-cumulative-interest');
    const kpiLiability = document.getElementById('kpi-total-liability');

    // Transaction Form & Lists
    const txForm = document.getElementById('transaction-form');
    const txTypeSelect = document.getElementById('tx-type');
    const txAmountInput = document.getElementById('tx-amount');
    const txDateInput = document.getElementById('tx-date');
    const txNotesInput = document.getElementById('tx-notes');

    const txList = document.getElementById('tx-list');
    const txCountBadge = document.getElementById('tx-count-badge');
    const txLoadingIndicator = document.getElementById('tx-loading-indicator');
    const txEmptyState = document.getElementById('tx-empty-state');

    // Ledger Table
    const ledgerTableBody = document.getElementById('ledger-table-body');
    const ledgerRowsBadge = document.getElementById('ledger-rows-badge');
    const ledgerEmptyState = document.getElementById('ledger-empty-state');

    // Installment & EMI Card caching
    const installmentCard = document.getElementById('installment-estimator-card');
    const instRemainingDays = document.getElementById('installment-remaining-days');
    const instDailyAmount = document.getElementById('inst-daily-amount');
    const instMonthlyEmi = document.getElementById('inst-monthly-emi');
    const instFutureInterest = document.getElementById('inst-future-interest');
    const instTotalGoal = document.getElementById('inst-total-goal');

    // --- UTILITIES ---

    // Format JavaScript Date into standard YYYY-MM-DD local string
    function formatDateLocal(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    // Initialize Default Dates to Today
    function initializeDates() {
        const today = new Date();
        const todayStr = formatDateLocal(today);
        targetDateInput.value = todayStr;
        txDateInput.value = todayStr;
    }

    // Format Currency Safely
    function formatMoney(amount) {
        return currencyFormatter.format(amount || 0);
    }

    // --- API CORE CLIENTS ---

    // 1. Fetch DB Status and style badges accordingly
    async function checkDbStatus() {
        try {
            const response = await fetch('/api/status');
            const data = await response.json();

            // Remove check states
            dbBadge.className = 'db-status-badge';

            if (data.success) {
                const status = data.status;
                if (status.dbType === 'supabase') {
                    if (status.showSupabaseInstructions) {
                        dbBadge.classList.add('demo');
                        dbBadge.querySelector('.status-label').innerText = 'Supabase: Table Missing';
                        dbAlertBanner.classList.remove('hidden');

                        // Update Alert Banner details for Supabase specifically
                        dbAlertBanner.querySelector('h3').innerText = 'Supabase Cloud Table Missing';
                        dbAlertBanner.querySelector('p').innerHTML = 'Connected to your Supabase Cloud project successfully, but the <strong>transactions</strong> table was not found in your schema cache. We have activated an <strong>In-Memory Demo Database</strong> with sample transactions so you can test all ledger math immediately!';

                        const instructions = dbAlertBanner.querySelector('.db-setup-instructions');
                        instructions.innerHTML = `
                            <p class="instructions-title">To initialize the table in Supabase Cloud:</p>
                            <ol>
                                <li>Open your <a href="https://supabase.com" target="_blank" style="color: #8b5cf6; text-decoration: underline; font-weight: 600;">Supabase Dashboard</a> and open your <strong>Quiloo</strong> project.</li>
                                <li>Go to the <strong>SQL Editor</strong> in the left navigation sidebar.</li>
                                <li>Click <strong>New query</strong>, copy the contents of your local <code>db/schema.sql</code> file, and paste it.</li>
                                <li>Click <strong>Run</strong>. Once the query executes successfully, refresh this page!</li>
                            </ol>
                        `;
                    } else {
                        dbBadge.classList.add('connected');
                        dbBadge.querySelector('.status-label').innerText = 'Supabase Cloud (Connected)';
                        dbAlertBanner.classList.add('hidden');
                    }
                } else if (status.dbType === 'postgres') {
                    dbBadge.classList.add('connected');
                    dbBadge.querySelector('.status-label').innerText = `Postgres: ${status.connectionConfig.database}`;
                    dbAlertBanner.classList.add('hidden');
                } else {
                    dbBadge.classList.add('demo');
                    dbBadge.querySelector('.status-label').innerText = 'Demo Mode (In-Memory)';
                    dbAlertBanner.classList.remove('hidden');
                }
            } else {
                throw new Error('Invalid status check payload');
            }
        } catch (err) {
            console.error('Failed to contact DB status API:', err);
            dbBadge.className = 'db-status-badge';
            dbBadge.classList.add('checking');
            dbBadge.querySelector('.status-label').innerText = 'Disconnected from Server';
        }
    }

    // 2. Load Transaction Record Listing
    async function loadTransactions() {
        txLoadingIndicator.classList.remove('hidden');
        txEmptyState.classList.add('hidden');
        txList.innerHTML = '';

        try {
            const response = await fetch('/api/transactions');
            const data = await response.json();

            txLoadingIndicator.classList.add('hidden');

            if (data.success && data.transactions.length > 0) {
                txCountBadge.innerText = data.transactions.length;
                txEmptyState.classList.add('hidden');

                // Populate transaction nodes
                data.transactions.forEach(tx => {
                    const formattedDate = formatDateLocal(new Date(tx.date));
                    const isDisbursement = tx.type === 'disbursement';
                    const sign = isDisbursement ? '+' : '-';
                    const badgeText = tx.type.replace('_', ' ');

                    const li = document.createElement('li');
                    li.className = 'tx-item';
                    li.setAttribute('data-id', tx.id);

                    li.innerHTML = `
                        <div class="tx-details">
                            <div class="tx-info-row">
                                <span class="tx-badge ${tx.type}">${badgeText}</span>
                                <span class="tx-date">${formattedDate}</span>
                            </div>
                            <span class="tx-notes" title="${tx.notes || 'No description'}">
                                ${tx.notes || '<em>No description provided</em>'}
                            </span>
                        </div>
                        <div class="tx-amount-delete">
                            <span class="tx-amount ${tx.type}">
                                ${sign}${formatMoney(tx.amount)}
                            </span>
                            <button class="btn-delete-tx" data-id="${tx.id}" title="Delete Transaction">
                                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>
                                </svg>
                            </button>
                        </div>
                    `;

                    // Attach delete list trigger
                    li.querySelector('.btn-delete-tx').addEventListener('click', async (e) => {
                        const id = e.currentTarget.getAttribute('data-id');
                        await deleteTransaction(id);
                    });

                    txList.appendChild(li);
                });
            } else {
                txCountBadge.innerText = '0';
                txEmptyState.classList.remove('hidden');
            }
        } catch (err) {
            console.error('Failed to load transactions list:', err);
            txLoadingIndicator.classList.add('hidden');
            txEmptyState.classList.remove('hidden');
            txEmptyState.querySelector('p').innerText = 'Could not load recorded entries.';
        }
    }

    // 3. Delete a Transaction
    async function deleteTransaction(id) {
        if (!confirm('Are you sure you want to delete this transaction? All interest calculations will be retroactively adjusted.')) {
            return;
        }

        try {
            const response = await fetch(`/api/transactions/${id}`, {
                method: 'DELETE'
            });
            const data = await response.json();

            if (data.success) {
                // Refresh both the listing and ledger calculations
                await loadTransactions();
                await fetchAndCalculateLedger();
            } else {
                alert(`Delete failed: ${data.error}`);
            }
        } catch (err) {
            console.error('Failed to execute delete API request:', err);
            alert('Failed to connect to server to delete transaction.');
        }
    }

    // 4. Fetch Ledger Calculations & Update Layout Elements
    async function fetchAndCalculateLedger() {
        // Show table loading states
        ledgerTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="table-loading">
                    <div class="loading-state">
                        <span class="spinner"></span>
                        <p>Generating ledger entries...</p>
                    </div>
                </td>
            </tr>
        `;
        ledgerEmptyState.classList.add('hidden');

        // Build query endpoints
        const interestVal = parseFloat(interestInput.value) || 0;
        const targetDateVal = targetDateInput.value;
        const agreementDateVal = agreementDateInput.value || '';
        const url = `/api/ledger?interestRate=${interestVal}&currentDate=${targetDateVal}&agreementEndDate=${agreementDateVal}`;

        try {
            const response = await fetch(url);
            const data = await response.json();

            if (data.success) {
                updateKpis(data.summary);
                updateInstallmentCard(data.summary.installmentEstimation);
                populateLedgerTable(data.ledger);
                renderChart(data.ledger);
            } else {
                throw new Error(data.error);
            }
        } catch (err) {
            console.error('Failed to generate calculations:', err);
            ledgerTableBody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-right" style="text-align: center; color: var(--accent-danger); padding: 2rem;">
                        <strong>Calculation Error:</strong> ${err.message || 'Failed to process ledger interest mathematical loop.'}
                    </td>
                </tr>
            `;
        }
    }

    // --- DYNAMIC RENDERING HELPERS ---

    // Populate KPI summary panels
    function updateKpis(summary) {
        kpiDisbursed.innerText = formatMoney(summary.totalDisbursed);
        kpiRepaid.innerText = formatMoney(summary.totalRepaid);
        kpiPrincipal.innerText = formatMoney(summary.currentPrincipal);
        kpiInterest.innerText = formatMoney(summary.cumulativeInterest);
        kpiLiability.innerText = formatMoney(summary.totalOutstandingLiability);

        // Add subtle animation bump on reload
        const kpiValues = document.querySelectorAll('.kpi-value');
        kpiValues.forEach(el => {
            el.classList.remove('kpi-bounce');
            void el.offsetWidth; // Trigger reflow for animation restart
            el.classList.add('kpi-bounce');
        });
    }

    // Update Installment Estimator Card
    function updateInstallmentCard(estimation) {
        if (!estimation) {
            installmentCard.classList.add('hidden');
            return;
        }

        installmentCard.classList.remove('hidden');
        instRemainingDays.innerText = `${estimation.remainingDays} day${estimation.remainingDays === 1 ? '' : 's'} remaining`;
        instDailyAmount.innerText = formatMoney(estimation.dailyInstallment);
        instMonthlyEmi.innerText = formatMoney(estimation.monthlyEmi);
        instFutureInterest.innerText = formatMoney(estimation.estimatedFutureInterest);
        instTotalGoal.innerText = formatMoney(estimation.totalRepaymentRequired);
    }

    // Populate chronological daily ledger
    function populateLedgerTable(ledger) {
        ledgerTableBody.innerHTML = '';

        if (!ledger || ledger.length === 0) {
            ledgerRowsBadge.innerText = '0 days';
            ledgerEmptyState.classList.remove('hidden');
            return;
        }

        ledgerRowsBadge.innerText = `${ledger.length} day${ledger.length === 1 ? '' : 's'}`;
        ledgerEmptyState.classList.add('hidden');

        ledger.forEach(row => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${row.date}</strong></td>
                <td class="text-right">${formatMoney(row.basePrincipal)}</td>
                <td class="text-right" style="color: var(--accent-warning); font-family: monospace;">$${row.dailyInterestAccrued.toFixed(4)}</td>
                <td class="text-right" style="color: var(--accent-warning);">${formatMoney(row.cumulativeInterestAccrued)}</td>
                <td class="text-right" style="font-weight: 700; color: var(--accent-primary);">${formatMoney(row.totalOutstandingLiability)}</td>
            `;
            ledgerTableBody.appendChild(tr);
        });
    }

    // Render interactive Area Graph
    function renderChart(ledger) {
        const ctx = document.getElementById('ledger-chart').getContext('2d');

        // Safety: Always destroy active chart instance first to prevent layout jumping/glitching
        if (ledgerChart) {
            ledgerChart.destroy();
        }

        if (!ledger || ledger.length === 0) {
            return;
        }

        const dates = ledger.map(item => item.date);
        const principals = ledger.map(item => item.basePrincipal);
        const interests = ledger.map(item => item.cumulativeInterestAccrued);
        const liabilities = ledger.map(item => item.totalOutstandingLiability);

        // Chart styling variables matching CSS tokens
        const principalColor = '#6366f1';
        const interestColor = '#f59e0b';
        const liabilityColor = '#8b5cf6';

        ledgerChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: dates,
                datasets: [
                    {
                        label: 'Principal',
                        data: principals,
                        borderColor: principalColor,
                        borderWidth: 2,
                        backgroundColor: 'rgba(99, 102, 241, 0.05)',
                        fill: true,
                        tension: 0.2,
                        pointRadius: 1,
                        pointHoverRadius: 5
                    },
                    {
                        label: 'Accrued Interest',
                        data: interests,
                        borderColor: interestColor,
                        borderWidth: 2,
                        backgroundColor: 'rgba(245, 158, 11, 0.05)',
                        fill: true,
                        tension: 0.2,
                        pointRadius: 1,
                        pointHoverRadius: 5
                    },
                    {
                        label: 'Total Liability',
                        data: liabilities,
                        borderColor: liabilityColor,
                        borderWidth: 3,
                        backgroundColor: 'rgba(139, 92, 246, 0.1)',
                        fill: true,
                        tension: 0.2,
                        pointRadius: 2,
                        pointHoverRadius: 6,
                        shadowColor: 'rgba(139, 92, 246, 0.3)',
                        shadowBlur: 10
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false // We use our own customized header legend labels
                    },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        backgroundColor: '#12161c',
                        titleColor: '#e2e8f0',
                        bodyColor: '#e2e8f0',
                        borderColor: 'rgba(255,255,255,0.08)',
                        borderWidth: 1,
                        padding: 10,
                        bodyFont: {
                            family: 'Inter'
                        },
                        titleFont: {
                            family: 'Outfit',
                            weight: 'bold'
                        },
                        callbacks: {
                            label: function (context) {
                                let label = context.dataset.label || '';
                                if (label) {
                                    label += ': ';
                                }
                                if (context.parsed.y !== null) {
                                    label += currencyFormatter.format(context.parsed.y);
                                }
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: {
                            color: 'rgba(255, 255, 255, 0.03)',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#94a3b8',
                            font: {
                                size: 10,
                                family: 'Inter'
                            },
                            maxTicksLimit: 10
                        }
                    },
                    y: {
                        grid: {
                            color: 'rgba(255, 255, 255, 0.03)',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#94a3b8',
                            font: {
                                size: 10,
                                family: 'Inter'
                            },
                            callback: function (value) {
                                return '$' + value.toLocaleString();
                            }
                        }
                    }
                }
            }
        });
    }

    // --- EVENT LISTENERS ---

    // Re-trigger Calculations
    btnRecalculate.addEventListener('click', fetchAndCalculateLedger);

    // Form Submission: Create new transaction
    txForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const type = txTypeSelect.value;
        const amount = parseFloat(txAmountInput.value);
        const date = txDateInput.value;
        const notes = txNotesInput.value.trim();

        if (!type || isNaN(amount) || amount <= 0 || !date) {
            alert('Please review all inputs for validity.');
            return;
        }

        try {
            const response = await fetch('/api/transactions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ type, amount, date, notes })
            });

            const data = await response.json();

            if (data.success) {
                // Reset form inputs (preserve date for easy batch logging)
                txAmountInput.value = '';
                txNotesInput.value = '';

                // Reload transactions and re-calculate ledger
                await loadTransactions();
                await fetchAndCalculateLedger();

                // Small micro-interaction: focus back on amount for easy logging
                txAmountInput.focus();
            } else {
                alert(`Error saving transaction: ${data.error}`);
            }
        } catch (err) {
            console.error('Failed to post transaction details:', err);
            alert('Failed to connect to Express backend server.');
        }
    });

    // --- INITIAL BOOTSTRAP ---
    initializeDates();
    checkDbStatus();
    loadTransactions();
    fetchAndCalculateLedger();
});
