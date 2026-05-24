/* ==========================================================================
   QUILOO FRONT-END CORE INTERACTION ENGINE
   ========================================================================== */

// Register PWA Service Worker for Offline Caching and Installability
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then(reg => {
                console.log('🚀 [PWA] Service Worker registered successfully scope:', reg.scope);
                // Force check for sw.js script updates immediately on page load
                reg.update();
            })
            .catch(err => console.warn('⚠️ [PWA] Service Worker registration failed:', err));
    });
}

document.addEventListener('DOMContentLoaded', () => {

    // --- STATE VARIABLES ---
    let ledgerChart = null;
    let adminToken = localStorage.getItem('adminToken') || null;
    let isAdmin = !!adminToken;
    let selectedUploadFile = null;
    let allDocuments = []; // Stores documents for client-side search and category filtering
    let activeFilter = 'All';
    let searchPhrase = '';
    let deferredPrompt = null; // Stashes the PWA installation trigger event

    const currencyFormatter = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    // --- DOM ELEMENT CACHING ---
    const dbBadge = document.getElementById('db-status-badge');
    const dbAlertBanner = document.getElementById('db-alert-banner');
    const pwaBanner = document.getElementById('pwa-install-banner');
    const btnPwaInstall = document.getElementById('btn-pwa-install');
    const btnPwaDismiss = document.getElementById('btn-pwa-dismiss');

    // Controls & Persistent Agreement Settings
    const agreementStartInput = document.getElementById('agreement-start-input');
    const agreementEndInput = document.getElementById('agreement-end-input');
    const agreementRateInput = document.getElementById('agreement-rate-input');
    const btnSaveSettings = document.getElementById('btn-save-settings');
    const targetDateInput = document.getElementById('calculation-date-input');
    const btnRecalculate = document.getElementById('btn-recalculate');

    // KPI Cards
    const kpiDisbursed = document.getElementById('kpi-total-disbursed');
    const kpiRepaid = document.getElementById('kpi-total-repaid');
    const kpiPrincipal = document.getElementById('kpi-current-principal');
    const kpiInterest = document.getElementById('kpi-cumulative-interest');
    const kpiLiability = document.getElementById('kpi-total-liability');

    // Transaction Form, Registry & Locks
    const txForm = document.getElementById('transaction-form');
    const txTypeSelect = document.getElementById('tx-type');
    const txAmountInput = document.getElementById('tx-amount');
    const txDateInput = document.getElementById('tx-date');
    const txNotesInput = document.getElementById('tx-notes');
    const formAdminLock = document.getElementById('form-admin-lock');

    const txList = document.getElementById('tx-list');
    const txCountBadge = document.getElementById('tx-count-badge');
    const txLoadingIndicator = document.getElementById('tx-loading-indicator');
    const txEmptyState = document.getElementById('tx-empty-state');

    // Ledger Table
    const ledgerTableBody = document.getElementById('ledger-table-body');
    const ledgerRowsBadge = document.getElementById('ledger-rows-badge');
    const ledgerEmptyState = document.getElementById('ledger-empty-state');
    const ledgerCardsMobile = document.getElementById('ledger-cards-mobile');

    // Installment & EMI Card
    const installmentCard = document.getElementById('installment-estimator-card');
    const instRemainingDays = document.getElementById('installment-remaining-days');
    const instDailyAmount = document.getElementById('inst-daily-amount');
    const instMonthlyEmi = document.getElementById('inst-monthly-emi');
    const instFutureInterest = document.getElementById('inst-future-interest');
    const instTotalGoal = document.getElementById('inst-total-goal');

    // Admin Action Triggers
    const btnAdminAccess = document.getElementById('btn-admin-access');
    const btnChangePassword = document.getElementById('btn-change-password');
    const adminBtnLabel = document.getElementById('admin-btn-label');
    const readOnlyBanner = document.getElementById('read-only-banner');

    // Modals
    const modalLogin = document.getElementById('modal-login');
    const btnLoginClose = document.getElementById('btn-login-close');
    const formLogin = document.getElementById('form-login');
    const loginUsernameInput = document.getElementById('login-username');
    const loginPasswordInput = document.getElementById('login-password');
    const linkForgotPassword = document.getElementById('link-forgot-password');

    const modalChangePassword = document.getElementById('modal-change-password');
    const btnChangePassClose = document.getElementById('btn-change-pass-close');
    const formChangePassword = document.getElementById('form-change-password');
    const changeNewPasswordInput = document.getElementById('change-new-password');

    const modalPreview = document.getElementById('modal-preview');
    const btnPreviewClose = document.getElementById('btn-preview-close');
    const previewTitle = document.getElementById('preview-title');
    const previewBody = document.getElementById('preview-body');
    const previewDownloadLink = document.getElementById('preview-download-link');

    // Documents Vault Redesigned Uploader
    const docAdminUploader = document.getElementById('doc-admin-uploader');
    const uploaderDropzoneView = document.getElementById('uploader-dropzone-view');
    const uploaderSelectedView = document.getElementById('uploader-selected-view');
    const selectedFileName = document.getElementById('selected-file-name');
    const selectedFileMeta = document.getElementById('selected-file-meta');
    const btnClearSelectedFile = document.getElementById('btn-clear-selected-file');
    const docCategorySelect = document.getElementById('doc-category-select');
    const btnUploadSubmit = document.getElementById('btn-upload-submit');

    // Documents Vault Search, Filters & Grid
    const docUserNotice = document.getElementById('doc-user-notice');
    const docFileInput = document.getElementById('doc-file-input');
    const uploadProgressContainer = document.getElementById('upload-progress-container');
    const uploadProgressBar = document.getElementById('upload-progress-bar');
    const uploadStatusLabel = document.getElementById('upload-status-label');
    const docLoading = document.getElementById('doc-loading');
    const docEmptyState = document.getElementById('doc-empty-state');
    const docGrid = document.getElementById('doc-grid');
    const docCountBadge = document.getElementById('doc-count-badge');
    const docSearchInput = document.getElementById('doc-search-input');

    // --- UTILITIES ---

    // Format JavaScript Date into standard YYYY-MM-DD local string
    function formatDateLocal(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    // Initialize Default Dates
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

    // Convert file to Base64
    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => {
                const base64String = reader.result.split(',')[1];
                resolve(base64String);
            };
            reader.onerror = error => reject(error);
        });
    }

    // Helper to safely fetch and parse JSON, throwing clean errors for HTML/text/success-false responses
    async function safeFetchJson(url, options = {}) {
        try {
            const response = await fetch(url, options);
            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                const data = await response.json();
                if (!response.ok || (data && data.success === false)) {
                    throw new Error((data && data.error) || `Server error (Status ${response.status})`);
                }
                return data;
            } else {
                const text = await response.text();
                // Clean up html tags from summary if it is an html response
                const plainText = text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').substring(0, 120).trim();
                throw new Error(`Server returned non-JSON response (Status ${response.status}): ${plainText}...`);
            }
        } catch (err) {
            console.error(`safeFetchJson error for ${url}:`, err);
            throw err;
        }
    }

    // --- ADMIN SESSION MANAGEMENT & UI RESTRICTION ---

    function updateUIState(newAdminState) {
        adminToken = localStorage.getItem('adminToken') || null;
        isAdmin = newAdminState && !!adminToken;

        if (isAdmin) {
            // Show lock removed, allow edits
            formAdminLock.classList.add('hidden');
            docAdminUploader.classList.remove('hidden');
            docUserNotice.classList.add('hidden');
            btnSaveSettings.classList.remove('hidden');
            btnChangePassword.classList.remove('hidden');

            // Set inputs active
            document.querySelectorAll('.admin-only-input').forEach(input => {
                input.readOnly = false;
                input.disabled = false;
                input.style.background = 'rgba(0, 0, 0, 0.25)';
                input.style.borderStyle = 'solid';
                input.style.color = '#fff';
            });

            // Update top action bar buttons
            adminBtnLabel.innerText = 'Admin Logout';
            btnAdminAccess.classList.remove('btn-secondary');
            btnAdminAccess.classList.add('btn-primary');
            btnAdminAccess.querySelector('svg').innerHTML = `
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 019.9-1"/>
            `; // Open padlock SVG path

            // Update Read-Only badge state
            readOnlyBanner.innerText = 'Administrator View';
            readOnlyBanner.style.background = 'rgba(16, 185, 129, 0.08)';
            readOnlyBanner.style.color = 'var(--accent-success)';
            readOnlyBanner.style.borderColor = 'rgba(16, 185, 129, 0.2)';
        } else {
            // Lockdown edit capabilities
            formAdminLock.classList.remove('hidden');
            docAdminUploader.classList.add('hidden');
            docUserNotice.classList.remove('hidden');
            btnSaveSettings.classList.add('hidden');
            btnChangePassword.classList.add('hidden');

            // Reset any active selection
            clearSelectedUploadFile();

            // Force read-only configurations
            document.querySelectorAll('.admin-only-input').forEach(input => {
                input.readOnly = true;
                input.disabled = true;
                input.style.background = 'rgba(255,255,255,0.02)';
                input.style.borderStyle = 'dashed';
                input.style.color = 'var(--color-text-muted)';
            });

            // Update top action bar buttons
            adminBtnLabel.innerText = 'Admin Access';
            btnAdminAccess.classList.remove('btn-primary');
            btnAdminAccess.classList.add('btn-secondary');
            btnAdminAccess.querySelector('svg').innerHTML = `
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>
            `; // Closed padlock SVG path

            // Update Read-Only badge state
            readOnlyBanner.innerText = 'User View (Read-Only)';
            readOnlyBanner.style.background = 'rgba(99, 102, 241, 0.05)';
            readOnlyBanner.style.color = 'var(--color-text-muted)';
            readOnlyBanner.style.borderColor = 'rgba(99, 102, 241, 0.1)';
        }

        // Reload data to reflect change-state (especially delete triggers)
        loadTransactions();
        loadDocuments();
    }

    // --- API SERVICE CALLS ---

    // 1. Fetch DB Status
    async function checkDbStatus() {
        try {
            const response = await fetch('/api/status');
            const data = await response.json();

            dbBadge.className = 'db-status-badge';

            if (data.success) {
                const status = data.status;
                if (status.dbType === 'supabase') {
                    if (status.showSupabaseInstructions) {
                        dbBadge.classList.add('demo');
                        dbBadge.querySelector('.status-label').innerText = 'Supabase: Tables Missing';
                        dbAlertBanner.classList.remove('hidden');

                        dbAlertBanner.querySelector('h3').innerText = 'Supabase Cloud Tables Missing';
                        
                        const missingDetail = status.errorMessage || 'transactions, admin_config, documents';
                        dbAlertBanner.querySelector('p').innerHTML = `Connected to your Supabase Cloud project successfully, but some required database tables (<strong>${missingDetail}</strong>) were not found in your schema cache. We have temporarily activated an <strong>In-Memory Demo Database</strong> with sample transactions so you can test all ledger math immediately!`;

                        const instructions = dbAlertBanner.querySelector('.db-setup-instructions');
                        instructions.innerHTML = `
                            <p class="instructions-title">To initialize the required tables in Supabase Cloud:</p>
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

    // 2. Load Agreement Details Configurations
    async function loadAdminConfig() {
        try {
            const data = await safeFetchJson('/api/admin/config');
            if (data.config) {
                const conf = data.config;
                agreementStartInput.value = conf.agreement_start_date ? formatDateLocal(new Date(conf.agreement_start_date)) : '';
                agreementEndInput.value = conf.agreement_end_date ? formatDateLocal(new Date(conf.agreement_end_date)) : '';
                agreementRateInput.value = conf.agreement_interest_rate || '14';
            }
        } catch (err) {
            console.error('Failed to load agreement configurations:', err);
        }
    }

    // 3. Save Agreement Configurations
    async function saveAdminConfig() {
        adminToken = localStorage.getItem('adminToken') || null;
        if (!isAdmin || !adminToken) {
            alert('Operation rejected. You must be authenticated as an administrator.');
            return;
        }

        const start_date = agreementStartInput.value;
        const end_date = agreementEndInput.value;
        const interest_rate = agreementRateInput.value;

        try {
            await safeFetchJson('/api/admin/config', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ start_date, end_date, interest_rate })
            });

            alert('Agreement configurations saved and persistently locked!');
            await fetchAndCalculateLedger();
        } catch (err) {
            console.error('Failed to update config options:', err);
            alert(`Save failed: ${err.message}`);
        }
    }

    // 4. Load Transaction Listings
    async function loadTransactions() {
        txLoadingIndicator.classList.remove('hidden');
        txEmptyState.classList.add('hidden');
        txList.innerHTML = '';

        try {
            const data = await safeFetchJson('/api/transactions');
            txLoadingIndicator.classList.add('hidden');

            if (data.transactions && data.transactions.length > 0) {
                txCountBadge.innerText = data.transactions.length;
                txEmptyState.classList.add('hidden');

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
                            ${isAdmin ? `
                            <button class="btn-delete-tx" data-id="${tx.id}" title="Delete Transaction">
                                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>
                                </svg>
                            </button>
                            ` : ''}
                        </div>
                    `;

                    if (isAdmin) {
                        li.querySelector('.btn-delete-tx').addEventListener('click', async (e) => {
                            const id = e.currentTarget.getAttribute('data-id');
                            await deleteTransaction(id);
                        });
                    }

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

    // 5. Delete a Transaction
    async function deleteTransaction(id) {
        adminToken = localStorage.getItem('adminToken') || null;
        if (!isAdmin || !adminToken) {
            alert('Access denied. Administrator session is required.');
            return;
        }

        if (!confirm('Are you sure you want to delete this transaction? All interest calculations will be retroactively adjusted.')) {
            return;
        }

        try {
            await safeFetchJson(`/api/transactions/${id}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${adminToken}`
                }
            });

            await loadTransactions();
            await fetchAndCalculateLedger();
        } catch (err) {
            console.error('Failed to execute delete API request:', err);
            alert(`Delete failed: ${err.message}`);
        }
    }

    // 6. Fetch Ledger Calculations
    async function fetchAndCalculateLedger() {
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

        const interestVal = parseFloat(agreementRateInput.value) || 0;
        const targetDateVal = targetDateInput.value;
        const agreementDateVal = agreementEndInput.value || '';
        const url = `/api/ledger?interestRate=${interestVal}&currentDate=${targetDateVal}&agreementEndDate=${agreementDateVal}`;

        try {
            const data = await safeFetchJson(url);

            updateKpis(data.summary);
            updateInstallmentCard(data.summary.installmentEstimation);
            populateLedgerTable(data.ledger);
            renderChart(data.ledger);
        } catch (err) {
            console.error('Failed to generate calculations:', err);
            ledgerTableBody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-right" style="text-align: center; color: var(--accent-danger); padding: 2rem;">
                        <strong>Calculation Error:</strong> ${err.message || 'Failed to process interest mathematical loop.'}
                    </td>
                </tr>
            `;
        }
    }

    // 7. Load Uploaded Documents Vault
    async function loadDocuments() {
        docLoading.classList.remove('hidden');
        docEmptyState.classList.add('hidden');
        docGrid.innerHTML = '';

        try {
            const data = await safeFetchJson('/api/documents');
            docLoading.classList.add('hidden');

            if (data.documents) {
                allDocuments = data.documents;
                filterAndRenderDocs();
            } else {
                docCountBadge.innerText = '0 documents';
                docEmptyState.classList.remove('hidden');
            }
        } catch (err) {
            console.error('Failed to load documents vault:', err);
            docLoading.classList.add('hidden');
            docEmptyState.classList.remove('hidden');
            docEmptyState.querySelector('p').innerText = 'Could not load vault records.';
        }
    }

    // Client-side category filtering and text search
    function filterAndRenderDocs() {
        const filtered = allDocuments.filter(doc => {
            const matchesSearch = doc.filename.toLowerCase().includes(searchPhrase.toLowerCase());
            const matchesCategory = activeFilter === 'All' || doc.category === activeFilter;
            return matchesSearch && matchesCategory;
        });

        renderDocumentsGrid(filtered);
    }

    // Render documents array
    function renderDocumentsGrid(docs) {
        docGrid.innerHTML = '';
        docCountBadge.innerText = `${docs.length} document${docs.length === 1 ? '' : 's'}`;

        if (docs.length === 0) {
            docEmptyState.classList.remove('hidden');
            return;
        }

        docEmptyState.classList.add('hidden');

        docs.forEach(doc => {
            const ext = doc.filename.split('.').pop().toLowerCase();
            const isPdf = ext === 'pdf';
            const fileClass = isPdf ? 'pdf' : 'image';
            const dateStr = formatDateLocal(new Date(doc.uploaded_at));
            const category = doc.category || 'Other';

            const div = document.createElement('div');
            div.className = `doc-card ${fileClass}`;
            div.innerHTML = `
                <div class="doc-icon-title">
                    <div class="doc-icon-wrapper">
                        ${isPdf ? `
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                        </svg>
                        ` : `
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
                        </svg>
                        `}
                    </div>
                    <div class="doc-info">
                        <span class="doc-name" title="${doc.filename}">${doc.filename}</span>
                        <span class="doc-badge ${category.toLowerCase()}">${category}</span>
                        <span class="doc-date">Uploaded ${dateStr}</span>
                    </div>
                </div>
                <div class="doc-actions">
                    <button class="btn-doc-preview" data-url="${doc.file_url}" data-name="${doc.filename}" title="Preview Document">
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 15px; height: 15px;">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                        </svg>
                    </button>
                    <a href="${doc.file_url}" target="_blank" class="btn-doc-download" title="Download Document" download>
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 15px; height: 15px;">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                    </a>
                    ${isAdmin ? `
                    <button class="btn-doc-delete" data-id="${doc.id}" title="Remove Document">
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 15px; height: 15px;">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                    ` : ''}
                </div>
            `;

            // Attach preview button logic
            div.querySelector('.btn-doc-preview').addEventListener('click', (e) => {
                const btn = e.currentTarget;
                const url = btn.getAttribute('data-url');
                const name = btn.getAttribute('data-name');
                openPreviewModal(url, name);
            });

            if (isAdmin) {
                div.querySelector('.btn-doc-delete').addEventListener('click', async (e) => {
                    const id = e.currentTarget.getAttribute('data-id');
                    await deleteDocument(id);
                });
            }

            docGrid.appendChild(div);
        });
    }

    // 8. Open Document Preview Modal
    function openPreviewModal(url, filename) {
        modalPreview.classList.remove('hidden');
        previewTitle.innerText = filename;
        previewDownloadLink.href = url;

        const ext = filename.split('.').pop().toLowerCase();
        const isPdf = ext === 'pdf';

        if (isPdf) {
            previewBody.innerHTML = `
                <iframe src="${url}" width="100%" height="480px" style="border: none; border-radius: 8px; background: #fff;"></iframe>
            `;
        } else {
            previewBody.innerHTML = `
                <img src="${url}" alt="${filename}" style="max-width: 100%; max-height: 480px; border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6); object-fit: contain;">
            `;
        }
    }

    // 9. Close Preview Modal
    function closePreviewModal() {
        modalPreview.classList.add('hidden');
        previewBody.innerHTML = '';
        previewTitle.innerText = 'Document Preview';
        previewDownloadLink.href = '#';
    }

    // 10. Upload File
    async function uploadDocument(file, category) {
        adminToken = localStorage.getItem('adminToken') || null;
        if (!isAdmin || !adminToken) return;

        uploadProgressContainer.classList.remove('hidden');
        uploadProgressBar.style.width = '20%';
        uploadStatusLabel.innerText = 'Reading file content...';
        uploadStatusLabel.style.color = '#fff';

        try {
            const base64Data = await fileToBase64(file);
            
            uploadProgressBar.style.width = '60%';
            uploadStatusLabel.innerText = 'Uploading to vault...';

            await safeFetchJson('/api/documents/upload', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({
                    filename: file.name,
                    fileData: base64Data,
                    category: category
                })
            });

            uploadProgressBar.style.width = '100%';
            uploadStatusLabel.innerText = 'Upload successful!';
            uploadStatusLabel.style.color = 'var(--accent-success)';

            setTimeout(() => {
                uploadProgressContainer.classList.add('hidden');
                uploadStatusLabel.innerText = '';
            }, 2000);

            await loadDocuments();
        } catch (err) {
            console.error('Upload operation failed:', err);
            uploadProgressBar.style.width = '0%';
            uploadStatusLabel.innerText = `Failed: ${err.message}`;
            uploadStatusLabel.style.color = 'var(--accent-danger)';
        }
    }

    // 11. Delete Document
    async function deleteDocument(id) {
        adminToken = localStorage.getItem('adminToken') || null;
        if (!isAdmin || !adminToken) return;

        if (!confirm('Are you sure you want to delete this business document? This action is irreversible.')) {
            return;
        }

        try {
            await safeFetchJson(`/api/documents/${id}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${adminToken}`
                }
            });

            await loadDocuments();
        } catch (err) {
            console.error('Delete document request failed:', err);
            alert(`Failed to delete document: ${err.message}`);
        }
    }

    // Helper: Select uploaded file structure
    function handleFileSelection(file) {
        selectedUploadFile = file;
        selectedFileName.innerText = file.name;
        const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
        const ext = file.name.split('.').pop().toUpperCase();
        selectedFileMeta.innerText = `${ext} File | ${sizeMb} MB`;

        uploaderDropzoneView.classList.add('hidden');
        uploaderSelectedView.classList.remove('hidden');
    }

    // Helper: Reset uploaded file selections
    function clearSelectedUploadFile() {
        selectedUploadFile = null;
        docFileInput.value = '';
        uploaderDropzoneView.classList.remove('hidden');
        uploaderSelectedView.classList.add('hidden');
    }

    // --- DYNAMIC RENDERING HELPERS ---

    // Populate KPI summary panels
    function updateKpis(summary) {
        kpiDisbursed.innerText = formatMoney(summary.totalDisbursed);
        kpiRepaid.innerText = formatMoney(summary.totalRepaid);
        kpiPrincipal.innerText = formatMoney(summary.currentPrincipal);
        kpiInterest.innerText = formatMoney(summary.cumulativeInterest);
        kpiLiability.innerText = formatMoney(summary.totalOutstandingLiability);

        const kpiValues = document.querySelectorAll('.kpi-value');
        kpiValues.forEach(el => {
            el.classList.remove('kpi-bounce');
            void el.offsetWidth; // Trigger reflow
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
        ledgerCardsMobile.innerHTML = '';

        if (!ledger || ledger.length === 0) {
            ledgerRowsBadge.innerText = '0 days';
            ledgerEmptyState.classList.remove('hidden');
            ledgerCardsMobile.classList.add('hidden');
            return;
        }

        ledgerRowsBadge.innerText = `${ledger.length} day${ledger.length === 1 ? '' : 's'}`;
        ledgerEmptyState.classList.add('hidden');

        // Show mobile cards container dynamically if on smaller screens
        if (window.innerWidth <= 768) {
            ledgerCardsMobile.classList.remove('hidden');
        } else {
            ledgerCardsMobile.classList.add('hidden');
        }

        ledger.forEach(row => {
            // 1. Render Desktop Table Row
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${row.date}</strong></td>
                <td class="text-right">${formatMoney(row.basePrincipal)}</td>
                <td class="text-right" style="color: var(--accent-warning); font-family: monospace;">₹${row.dailyInterestAccrued.toFixed(4)}</td>
                <td class="text-right" style="color: var(--accent-warning);">${formatMoney(row.cumulativeInterestAccrued)}</td>
                <td class="text-right" style="font-weight: 700; color: var(--accent-primary);">${formatMoney(row.totalOutstandingLiability)}</td>
            `;
            ledgerTableBody.appendChild(tr);

            // 2. Render Mobile Collapsible Card
            const card = document.createElement('div');
            card.className = 'mobile-ledger-card';
            card.innerHTML = `
                <div class="mobile-ledger-card-header">
                    <span class="date-text">${row.date}</span>
                    <div class="header-right">
                        <span class="liability-text">${formatMoney(row.totalOutstandingLiability)}</span>
                        <span class="card-toggle-arrow">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5">
                                <polyline points="6 9 12 15 18 9"/>
                            </svg>
                        </span>
                    </div>
                </div>
                <div class="mobile-ledger-card-details hidden">
                    <div class="detail-row">
                        <span class="label">Principal Base</span>
                        <span class="val">${formatMoney(row.basePrincipal)}</span>
                    </div>
                    <div class="detail-row">
                        <span class="label">Daily Accrued Interest</span>
                        <span class="val interest">₹${row.dailyInterestAccrued.toFixed(4)}</span>
                    </div>
                    <div class="detail-row">
                        <span class="label">Cumulative Accrued Interest</span>
                        <span class="val interest">${formatMoney(row.cumulativeInterestAccrued)}</span>
                    </div>
                </div>
            `;

            // Toggle expansion collapse detailed metrics when card clicked
            card.addEventListener('click', () => {
                const details = card.querySelector('.mobile-ledger-card-details');
                const isExpanded = card.classList.toggle('expanded');
                if (isExpanded) {
                    details.classList.remove('hidden');
                } else {
                    details.classList.add('hidden');
                }
            });

            ledgerCardsMobile.appendChild(card);
        });
    }

    // Attach resize listener to toggle mobile cards visibility dynamically
    window.addEventListener('resize', () => {
        if (ledgerCardsMobile) {
            if (window.innerWidth <= 768) {
                ledgerCardsMobile.classList.remove('hidden');
            } else {
                ledgerCardsMobile.classList.add('hidden');
            }
        }
    });

    // Render interactive Area Graph
    function renderChart(ledger) {
        const ctx = document.getElementById('ledger-chart').getContext('2d');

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
                        display: false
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
                                size: window.innerWidth <= 768 ? 8 : 10,
                                family: 'Inter'
                            },
                            maxTicksLimit: window.innerWidth <= 768 ? 5 : 10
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
                                size: window.innerWidth <= 768 ? 8 : 10,
                                family: 'Inter'
                            },
                            callback: function (value) {
                                if (window.innerWidth <= 768) {
                                    if (value >= 10000000) return '₹' + (value / 10000000).toFixed(1) + 'Cr';
                                    if (value >= 100000) return '₹' + (value / 100000).toFixed(1) + 'L';
                                    if (value >= 1000) return '₹' + (value / 1000).toFixed(1) + 'K';
                                }
                                return '₹' + value.toLocaleString('en-IN');
                            }
                        }
                    }
                }
            }
        });
    }

    // --- ADMINISTRATIVE MODAL EVENT CONTROLLERS ---

    // Admin Toggle (Access Form vs Log out)
    btnAdminAccess.addEventListener('click', () => {
        if (isAdmin) {
            // Log out flow
            if (confirm('Are you sure you want to log out of the administrator dashboard?')) {
                localStorage.removeItem('adminToken');
                updateUIState(false);
            }
        } else {
            // Log in overlay display
            modalLogin.classList.remove('hidden');
            loginUsernameInput.focus();
        }
    });

    // Close Login Modal
    if (btnLoginClose) {
        btnLoginClose.addEventListener('click', () => {
            modalLogin.classList.add('hidden');
            formLogin.reset();
        });
    }

    // Submit Login credentials
    formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = loginUsernameInput.value.trim();
        const password = loginPasswordInput.value;

        try {
            const data = await safeFetchJson('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });

            // Store local token
            localStorage.setItem('adminToken', data.token);
            modalLogin.classList.add('hidden');
            formLogin.reset();
            updateUIState(true);
        } catch (err) {
            console.error('Login action error:', err);
            alert(`Login failed: ${err.message}`);
        }
    });

    // Forgot Password Regenerator flow
    linkForgotPassword.addEventListener('click', async (e) => {
        e.preventDefault();
        
        if (!confirm('This will dynamically reset the administrator credentials and send randomly generated values to the registered email: rohit04bl@iimklive.com. Proceed?')) {
            return;
        }

        try {
            const data = await safeFetchJson('/api/admin/forgot-password', { method: 'POST' });

            let alertMsg = `✅ Credentials reset successfully!\n\nTemporary credentials have been dispatched to ${data.recipientEmail}.`;
            if (data.emailSent) {
                alertMsg += '\n\nThe message was successfully sent via SMTP.';
            } else {
                alertMsg += `\n\n⚠️ Mail dispatch error: ${data.emailError || 'SMTP not configured'}.\nTemporary credentials logged to backend terminal successfully for local developer console recovery.`;
            }
            alert(alertMsg);
            modalLogin.classList.add('hidden');
            formLogin.reset();
        } catch (err) {
            console.error('Password reset request error:', err);
            alert(`Reset failed: ${err.message}`);
        }
    });

    // Manual change password modal toggle
    btnChangePassword.addEventListener('click', () => {
        if (!isAdmin) return;
        modalChangePassword.classList.remove('hidden');
        changeNewPasswordInput.focus();
    });

    // Close change password
    if (btnChangePassClose) {
        btnChangePassClose.addEventListener('click', () => {
            modalChangePassword.classList.add('hidden');
            formChangePassword.reset();
        });
    }

    // Submit new password
    formChangePassword.addEventListener('submit', async (e) => {
        e.preventDefault();
        const newPassword = changeNewPasswordInput.value.trim();

        if (newPassword.length < 6) {
            alert('Password must be at least 6 characters in length.');
            return;
        }

        try {
            await safeFetchJson('/api/admin/change-password', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ newPassword })
            });

            alert('Success! Your administrator credentials have been securely updated.');
            modalChangePassword.classList.add('hidden');
            formChangePassword.reset();
        } catch (err) {
            console.error('Change password action error:', err);
            alert(`Update failed: ${err.message}`);
        }
    });

    // Close Preview Modal
    if (btnPreviewClose) {
        btnPreviewClose.addEventListener('click', closePreviewModal);
    }

    // Close modals on clicking overlay background
    window.addEventListener('click', (e) => {
        if (e.target === modalLogin) {
            modalLogin.classList.add('hidden');
            formLogin.reset();
        }
        if (e.target === modalChangePassword) {
            modalChangePassword.classList.add('hidden');
            formChangePassword.reset();
        }
        if (e.target === modalPreview) {
            closePreviewModal();
        }
    });

    // --- EVENT LISTENERS FOR CONTROLS & CALCULATOR ---

    // Config settings persistence save triggers
    btnSaveSettings.addEventListener('click', saveAdminConfig);

    // Re-trigger ledger updates
    btnRecalculate.addEventListener('click', fetchAndCalculateLedger);

    // Form Submission: Create new transaction
    txForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        adminToken = localStorage.getItem('adminToken') || null;
        if (!isAdmin || !adminToken) {
            alert('Operation rejected. Only administrators are allowed to write ledger records.');
            return;
        }

        const type = txTypeSelect.value;
        const amount = parseFloat(txAmountInput.value);
        const date = txDateInput.value;
        const notes = txNotesInput.value.trim();

        if (!type || isNaN(amount) || amount <= 0 || !date) {
            alert('Please review all inputs for validity.');
            return;
        }

        try {
            await safeFetchJson('/api/transactions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ type, amount, date, notes })
            });

            // Reset transaction values
            txAmountInput.value = '';
            txNotesInput.value = '';

            // Reload data views
            await loadTransactions();
            await fetchAndCalculateLedger();

            // Focus back on amount
            txAmountInput.focus();
        } catch (err) {
            console.error('Failed to post transaction details:', err);
            alert(`Error saving transaction: ${err.message}`);
        }
    });

    // --- DOCUMENTS VAULT DYNAMIC FILTERS & DRAFT ACTIONS ---

    // File Selection changed listener
    docFileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            if (file.size > 10 * 1024 * 1024) {
                alert('File size exceeds the 10MB limit.');
                return;
            }
            handleFileSelection(file);
        }
    });

    // Clear Selected File button click
    btnClearSelectedFile.addEventListener('click', clearSelectedUploadFile);

    // Upload Submit button click
    btnUploadSubmit.addEventListener('click', async () => {
        if (!selectedUploadFile) return;
        const category = docCategorySelect.value;
        await uploadDocument(selectedUploadFile, category);
        clearSelectedUploadFile();
    });

    // Drag-over styling
    docAdminUploader.addEventListener('dragover', (e) => {
        e.preventDefault();
        docAdminUploader.style.borderColor = 'var(--accent-info)';
        docAdminUploader.style.background = 'rgba(99, 102, 241, 0.05)';
    });

    docAdminUploader.addEventListener('dragleave', () => {
        docAdminUploader.style.borderColor = 'var(--border-color)';
        docAdminUploader.style.background = 'rgba(0,0,0,0.15)';
    });

    docAdminUploader.addEventListener('drop', (e) => {
        e.preventDefault();
        docAdminUploader.style.borderColor = 'var(--border-color)';
        docAdminUploader.style.background = 'rgba(0,0,0,0.15)';
        
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            const file = e.dataTransfer.files[0];
            const ext = file.name.split('.').pop().toLowerCase();
            const allowed = ['pdf', 'png', 'jpg', 'jpeg'];
            if (!allowed.includes(ext)) {
                alert('Unsupported file format. Please upload PDF, PNG, JPG, or JPEG.');
                return;
            }
            if (file.size > 10 * 1024 * 1024) {
                alert('File size exceeds the 10MB limit.');
                return;
            }
            handleFileSelection(file);
        }
    });

    // Document search box input changes
    docSearchInput.addEventListener('input', (e) => {
        searchPhrase = e.target.value.trim();
        filterAndRenderDocs();
    });

    // Badge Filter Tabs click hooks
    document.querySelectorAll('.filter-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
            e.currentTarget.classList.add('active');
            activeFilter = e.currentTarget.getAttribute('data-filter');
            filterAndRenderDocs();
        });
    });

    // --- PWA INSTALL BANNER EVENT LISTENERS ---
    const isMobileDevice = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isStandaloneApp = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    function showPwaBanner() {
        if (isStandaloneApp() || sessionStorage.getItem('pwa-banner-dismissed') === 'true') return;
        pwaBanner.classList.remove('hidden');
    }

    function hidePwaBanner(persistDismiss = false) {
        pwaBanner.classList.add('hidden');
        if (persistDismiss) {
            sessionStorage.setItem('pwa-banner-dismissed', 'true');
        }
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        showPwaBanner();
    });

    if (btnPwaDismiss) {
        btnPwaDismiss.addEventListener('click', () => {
            hidePwaBanner(true);
        });
    }

    if (btnPwaInstall) {
        btnPwaInstall.addEventListener('click', async () => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                const { outcome } = await deferredPrompt.userChoice;
                console.log(`[PWA] User choice outcome: ${outcome}`);
                deferredPrompt = null;
                if (outcome === 'accepted') {
                    hidePwaBanner(true);
                }
                return;
            }

            if (isMobileDevice && !isStandaloneApp()) {
                if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
                    alert('To install Quiloo on iOS, tap the Share button in Safari and choose "Add to Home Screen".');
                } else {
                    alert('Install prompt is not available yet. Refresh and try again from Chrome/Edge on Android.');
                }
            }
        });
    }

    window.addEventListener('appinstalled', () => {
        console.log('🎉 [PWA] Quiloo was successfully installed on home screen!');
        hidePwaBanner(true);
        deferredPrompt = null;
    });

    if (isMobileDevice && !isStandaloneApp()) {
        showPwaBanner();
    }

    // --- INITIAL BOOTSTRAP ---
    initializeDates();
    checkDbStatus();
    
    // Core bootstrap chain: Configuration load -> UI update -> initial calculator call
    loadAdminConfig().then(() => {
        updateUIState(isAdmin);
        fetchAndCalculateLedger();
    });
});
