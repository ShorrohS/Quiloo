/* ==========================================================================
   QUILOO FRONT-END CORE INTERACTION ENGINE (UPGRADED MULTI-ROLE)
   ========================================================================== */

// Register PWA Service Worker for Offline Caching and Installability
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' })
            .then(reg => {
                console.log('🚀 [PWA] Service Worker registered successfully scope:', reg.scope);
                reg.update();
            })
            .catch(err => console.warn('⚠️ [PWA] Service Worker registration failed:', err));
    });
}

document.addEventListener('DOMContentLoaded', () => {

    // --- STATE VARIABLES ---
    let ledgerChart = null;
    let capexEventSource = null;
    let authToken = localStorage.getItem('authToken') || localStorage.getItem('adminToken') || null;
    let currentUser = JSON.parse(localStorage.getItem('currentUser')) || null;
    const isLoggedOut = localStorage.getItem('loggedOut') === 'true';
    
    // Default to a temporary cached profile object if user profiles are not yet loaded from Supabase
    if (!authToken || !currentUser) {
        currentUser = {
            id: 'mock-user-uuid',
            email: 'user@demo.local',
            username: 'Guest Operator',
            role: 'Business_User'
        };
        authToken = 'mock-user-token';
        if (!isLoggedOut) {
            localStorage.setItem('authToken', authToken);
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
        }
    }
    
    // Default active tab: land on Tab 3 for Admin, Tab 1 for Business User
    let activeTab = currentUser && currentUser.role === 'Admin' ? 'tab-ledger' : 'tab-daily-ops';
    
    let selectedUploadFile = null;
    let allDocuments = []; // Stores documents for client-side search and category filtering
    let activeFilter = 'All';
    let searchPhrase = '';
    let deferredPrompt = null; // Stashes the PWA installation trigger event
    
    let supabase = null;

    function getAuthToken() {
        return authToken || localStorage.getItem('authToken') || localStorage.getItem('adminToken') || localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    }

    function getAuthToken() {
        return authToken || localStorage.getItem('authToken') || localStorage.getItem('adminToken') || localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    }

    async function handleUserSession(session) {
        try {
            if (session && session.user) {
                const user = session.user;
                
                // Query the profiles table explicitly to fetch role and username
                let { data: profile, error } = await supabase
                    .from('profiles')
                    .select('role, username')
                    .eq('id', user.id)
                    .single();
                
                if (error) {
                    console.error('Error querying profiles table for role:', error);
                }

                // Clear out hardcoded/default initialization strings.
                // If profile.role does not explicitly match 'Admin', lock down edit elements by default.
                const role = (profile && profile.role === 'Admin') ? 'Admin' : 'Business_User';
                const username = (profile && profile.username) || user.user_metadata?.username || user.email.split('@')[0];

                currentUser = {
                    id: user.id,
                    email: user.email,
                    username: username,
                    role: role
                };

                authToken = session.access_token;
                localStorage.setItem('authToken', authToken);
                localStorage.setItem('currentUser', JSON.stringify(currentUser));
                localStorage.removeItem('loggedOut');

                // Redirect routing override wrapped in try/catch to debug mobile session caching
                try {
                    if (role === 'Business_User') {
                        activeTab = 'tab-daily-ops';
                        
                        const tabBtnAdmin = document.getElementById('tab-btn-admin');
                        if (tabBtnAdmin) {
                            tabBtnAdmin.classList.add('hidden');
                        }

                        if (adminOnlyControls) {
                            adminOnlyControls.classList.add('hidden');
                            adminOnlyControls.hidden = true;
                            adminOnlyControls.style.display = 'none';
                        }

                        const dailyOpsBtn = document.querySelector('.tab-btn[data-tab="tab-daily-ops"]');
                        if (dailyOpsBtn) {
                            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                            dailyOpsBtn.classList.add('active');
                        }

                        // Programmatically trigger the active state on Daily Operations tab
                        switchTab('tab-daily-ops');
                    }
                } catch (redirectErr) {
                    console.error('⚠️ [Auth Caching] Error in redirect routing override during state change:', redirectErr);
                }

                updateUIState(true);
            }
        } catch (e) {
            console.error('⚠️ [handleUserSession] Exception:', e);
        }
    }

    async function initSupabase() {
        try {
            const response = await fetch('/api/auth/config');
            const config = await response.json();
            if (config.supabaseUrl && config.supabaseKey && window.supabase) {
                console.log('⚡ Initializing client-side Supabase SDK instance...');
                supabase = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);

                // Get active session immediately
                try {
                    const { data: { session } } = await supabase.auth.getSession();
                    if (session) {
                        await handleUserSession(session);
                    } else {
                        // If no session from Supabase, but we have a real JWT cached, clear it
                        if (authToken && authToken !== 'mock-user-token' && authToken !== 'mock-admin-token') {
                            console.log('⚠️ [Supabase Auth] Session is null and cached token is a real JWT. Session expired. Clearing session.');
                            currentUser = null;
                            authToken = null;
                            localStorage.removeItem('authToken');
                            localStorage.removeItem('currentUser');
                            
                            // Stop loaders
                            const txLoading = document.getElementById('tx-loading-indicator');
                            const docLoad = document.getElementById('doc-loading');
                            if (txLoading) txLoading.classList.add('hidden');
                            if (docLoad) docLoad.classList.add('hidden');
                            
                            updateUIState(false);
                        }
                    }
                } catch (sessionErr) {
                    console.warn('⚠️ Error getting initial session:', sessionErr);
                }

                // EXPLICIT ROLE EVALUATION ON STATE CHANGE:
                supabase.auth.onAuthStateChange(async (event, session) => {
                    console.log('🔄 [Supabase Auth] onAuthStateChange event:', event);
                    try {
                        if (session && session.user) {
                            await handleUserSession(session);
                        } else if (event === 'SIGNED_OUT') {
                            // Only clear on explicit SIGNED_OUT event
                            currentUser = null;
                            authToken = null;
                            localStorage.removeItem('authToken');
                            localStorage.removeItem('currentUser');
                            updateUIState(false);
                        } else {
                            // If session is null (expired or loading), and cached token is a real JWT, clear it
                            if (authToken && authToken !== 'mock-user-token' && authToken !== 'mock-admin-token') {
                                console.log('⚠️ [Supabase Auth] Auth state change session is null. Clearing expired cached token.');
                                currentUser = null;
                                authToken = null;
                                localStorage.removeItem('authToken');
                                localStorage.removeItem('currentUser');
                                updateUIState(false);
                            } else {
                                console.log('ℹ️ [Supabase Auth] Session is null or loading. Keeping cached session.');
                            }
                        }
                    } catch (e) {
                        console.error('⚠️ [Auth State Change] Exception in state listener:', e);
                    }
                });
            } else {
                console.log('💡 Supabase SDK or credentials not available. Standard API flow will be used.');
            }
        } catch (err) {
            console.warn('⚠️ Could not connect to Supabase config API:', err);
        }
    }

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

    // Transaction Form, Registry & Locks (Tab 3)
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

    // Ledger Table (Tab 3)
    const ledgerTableBody = document.getElementById('ledger-table-body');
    const ledgerRowsBadge = document.getElementById('ledger-rows-badge');
    const ledgerEmptyState = document.getElementById('ledger-empty-state');
    const ledgerCardsMobile = document.getElementById('ledger-cards-mobile');

    // Installment & EMI Card (Tab 3)
    const installmentCard = document.getElementById('installment-estimator-card');
    const instRemainingDays = document.getElementById('installment-remaining-days');
    const instDailyAmount = document.getElementById('inst-daily-amount');
    const instMonthlyEmi = document.getElementById('inst-monthly-emi');
    const instFutureInterest = document.getElementById('inst-future-interest');
    const instTotalGoal = document.getElementById('inst-total-goal');
    const adminOnlyControls = document.querySelector('.admin-only-view');

    // Admin Action Triggers (Legacy Modal Trigger, profile indicators)
    const userProfileBadge = document.getElementById('user-profile-badge');
    const usernameDisplay = document.getElementById('username-display');
    const btnUserLogout = document.getElementById('btn-user-logout');
    const readOnlyBanner = document.getElementById('read-only-banner');

    // Modals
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

    // --- TAB 1 DETAILED SELECTIONS ---
    let shopsList = [];
    let salesList = [];
    let opexList = [];
    let calendarCurrentDate = new Date();

    // Shop Manager elements
    const shopManagerForm = document.getElementById('shop-manager-form');
    const shopIdInput = document.getElementById('shop-id-input');
    const shopName = document.getElementById('shop-name');
    const shopType = document.getElementById('shop-type');
    const shopDefaultRate = document.getElementById('shop-default-rate');
    const shopPhone = document.getElementById('shop-phone');
    const btnSaveShop = document.getElementById('btn-save-shop');
    const btnCancelShopEdit = document.getElementById('btn-cancel-shop-edit');
    const shopsRegistryContainer = document.getElementById('shops-registry-container');

    // Daily Log Wizard elements
    const dailyLogWizard = document.getElementById('daily-log-wizard');
    const wizardDate = document.getElementById('wizard-date');
    const wizardShopSelect = document.getElementById('wizard-shop-select');
    const wizardEggsSold = document.getElementById('wizard-eggs-sold');
    const wizardRateApplied = document.getElementById('wizard-rate-applied');
    const wizardTotalRevenue = document.getElementById('wizard-total-revenue');
    const wizardWholesaleBuyout = document.getElementById('wizard-wholesale-buyout');
    const wizardWholesaleCost = document.getElementById('wizard-wholesale-cost');
    const wizardWholesaleCostContainer = document.getElementById('wizard-wholesale-cost-container');
    const wizardSalesNotes = document.getElementById('wizard-sales-notes');
    const wizardOpexCategory = document.getElementById('wizard-opex-category');
    const wizardOpexAmount = document.getElementById('wizard-opex-amount');
    const wizardOpexDesc = document.getElementById('wizard-opex-desc');

    // PnL Stats elements
    const pnlStatRevenue = document.getElementById('pnl-stat-revenue');
    const pnlStatEggs = document.getElementById('pnl-stat-eggs');
    const pnlStatOpex = document.getElementById('pnl-stat-opex');
    const pnlStatNet = document.getElementById('pnl-stat-net');
    const pnlStatNetSub = document.getElementById('pnl-stat-net-sub');

    // Calendar elements
    const calendarMonthYear = document.getElementById('calendar-month-year');
    const calendarDaysGrid = document.getElementById('calendar-days-grid');
    const btnCalendarPrev = document.getElementById('btn-calendar-prev');
    const btnCalendarNext = document.getElementById('btn-calendar-next');

    // History Table Bodies
    const wizardSalesTableBody = document.getElementById('wizard-sales-table-body');
    const wizardOpexTableBody = document.getElementById('wizard-opex-table-body');
    const salesHistoryCount = document.getElementById('sales-history-count');
    const opexHistoryCount = document.getElementById('opex-history-count');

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

        const wizardDateEl = document.getElementById('wizard-date');
        if (wizardDateEl) wizardDateEl.value = todayStr;

        const capexDate = document.getElementById('capex-date');
        if (capexDate) capexDate.value = todayStr;

        const reportStartDate = document.getElementById('report-start-date');
        const reportEndDate = document.getElementById('report-end-date');
        if (reportStartDate && reportEndDate) {
            const now = new Date();
            const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
            reportStartDate.value = formatDateLocal(firstDay);
            reportEndDate.value = todayStr;
        }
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
            
            // Check for explicit 401 Unauthorized status immediately
            if (response.status === 401) {
                console.warn('🔑 Session expired (401 Unauthorized). Clearing credentials and redirecting.');
                currentUser = null;
                authToken = null;
                localStorage.removeItem('authToken');
                localStorage.removeItem('adminToken');
                localStorage.removeItem('currentUser');
                alert("Session expired, please log in again");
                updateUIState(false);
                throw new Error('Session expired, please log in again');
            }

            if (contentType && contentType.includes('application/json')) {
                const data = await response.json();
                


                if (!response.ok || (data && data.success === false)) {
                    throw new Error((data && data.error) || `Server error (Status ${response.status})`);
                }
                return data;
            } else {
                const text = await response.text();
                const plainText = text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').substring(0, 120).trim();
                throw new Error(`Server returned non-JSON response (Status ${response.status}): ${plainText}...`);
            }
        } catch (err) {
            console.error(`safeFetchJson error for ${url}:`, err);
            throw err;
        }
    }

    // Aliases to support multiple naming conventions for initialization lifecycle as requested
    async function fetchInvestmentData() {
        console.log('🔄 [PWA Lifecycle] Calling fetchInvestmentData (fetchAndCalculateLedger)...');
        await fetchAndCalculateLedger();
        await loadTransactions();
    }

    async function loadCapexLedger() {
        console.log('🔄 [PWA Lifecycle] Calling loadCapexLedger (loadCapexInvoices)...');
        await loadCapexInvoices();
    }

    // Expose aliases globally for PWA lifecycle triggers
    window.fetchInvestmentData = fetchInvestmentData;
    window.loadCapexLedger = loadCapexLedger;

    // --- TAB ROUTING ENGINE ---
    function switchTab(clickedTabId) {
        const mappings = {
            'tab-daily-ops': 'daily-ops-panel',
            'tab-capex': 'capex-panel',
            'tab-ledger': 'ledger-panel'
        };
        
        let activeKey = Object.keys(mappings).find(key => clickedTabId.includes(key.replace('tab-', ''))) || 'tab-daily-ops';
        
        activeTab = activeKey;
        
        Object.keys(mappings).forEach(btnId => {
            const panel = document.getElementById(mappings[btnId]);
            const btn = document.getElementById(btnId);
            if (panel) {
                if (btnId === activeKey) {
                    panel.style.setProperty('display', 'block', 'important');
                    if (btn) btn.classList.add('active', 'active-tab-style');
                } else {
                    panel.style.setProperty('display', 'none', 'important');
                    if (btn) btn.classList.remove('active', 'active-tab-style');
                }
            }
        });

        // Run loaders safely for the activated tab view
        if (activeKey === 'tab-daily-ops') {
            if (typeof loadShopsList === 'function') loadShopsList();
            if (typeof loadEggSalesList === 'function') loadEggSalesList();
            if (typeof loadOpexList === 'function') loadOpexList();
            if (typeof loadFinancialReports === 'function') loadFinancialReports();
        }
        if (activeKey === 'tab-capex' && typeof loadCapexInvoices === 'function') loadCapexInvoices();
        if (activeKey === 'tab-ledger') {
            if (typeof loadTransactions === 'function') loadTransactions();
            if (typeof fetchAndCalculateLedger === 'function') fetchAndCalculateLedger();
            if (typeof loadDocuments === 'function') loadDocuments();
        }
    }


    // --- SESSION STATE MANAGER ---
    function updateUIState(loggedIn) {
        authToken = localStorage.getItem('authToken') || localStorage.getItem('adminToken') || null;
        currentUser = JSON.parse(localStorage.getItem('currentUser')) || null;
        const hasSession = loggedIn && !!authToken && !!currentUser;

        const loginScreen = document.getElementById('login-screen');
        const appContainer = document.getElementById('app-container');
        const tabBtnAdmin = document.getElementById('tab-btn-admin');
        const tabLedgerReadonlyBanner = document.getElementById('tab-ledger-readonly-banner');

        if (hasSession) {
            loginScreen.classList.add('hidden');
            appContainer.classList.remove('hidden');

            // Dynamically inject custom username and role label
            if (usernameDisplay) {
                if (currentUser.role === 'Business_User') {
                    usernameDisplay.innerText = currentUser.username + ' (Business User)';
                } else if (currentUser.role === 'Admin') {
                    usernameDisplay.innerText = currentUser.username + ' (Admin)';
                } else {
                    usernameDisplay.innerText = currentUser.username;
                }
            }
            userProfileBadge.classList.remove('hidden');

            // Redirect routing override wrapped in try/catch to debug mobile session caching
            try {
                if (currentUser.role === 'Business_User') {
                    // Clear any 'Admin Panel' tabs from the active view
                    if (tabBtnAdmin) {
                        tabBtnAdmin.classList.add('hidden');
                    }
                    
                    // Completely hide the admin ledger control buttons
                    if (adminOnlyControls) {
                        adminOnlyControls.classList.add('hidden');
                        adminOnlyControls.hidden = true;
                        adminOnlyControls.style.display = 'none';
                    }

                    // Force tab back to Daily Operations if admin pages were somehow selected
                    if (activeTab === 'tab-admin' || activeTab === 'admin-panel') {
                        activeTab = 'tab-daily-ops';
                    }
                }
            } catch (err) {
                console.error('⚠️ [Auth Caching] Error in redirect routing override:', err);
            }

            const appTabs = document.getElementById('app-tabs');
            // Apply global visual permission modifications
            if (currentUser.role === 'Admin') {
                if (tabBtnAdmin) tabBtnAdmin.classList.remove('hidden');
                tabLedgerReadonlyBanner.classList.add('hidden');

                // Unlock forms and configurations on Tab 3
                formAdminLock.classList.add('hidden');
                docAdminUploader.classList.remove('hidden');
                docUserNotice.classList.add('hidden');
                btnSaveSettings.classList.remove('hidden');

                if (adminOnlyControls) {
                    adminOnlyControls.classList.remove('hidden');
                    adminOnlyControls.hidden = false;
                    adminOnlyControls.style.display = 'flex';
                }
                targetDateInput.hidden = false;
                targetDateInput.disabled = false;
                btnRecalculate.hidden = false;
                btnRecalculate.disabled = false;

                document.querySelectorAll('.admin-only-input').forEach(input => {
                    input.readOnly = false;
                    input.disabled = false;
                    input.style.background = 'rgba(0, 0, 0, 0.25)';
                    input.style.borderStyle = 'solid';
                    input.style.color = '#fff';
                });

                readOnlyBanner.innerText = 'Administrator View';
                readOnlyBanner.style.background = 'rgba(16, 185, 129, 0.08)';
                readOnlyBanner.style.color = 'var(--accent-success)';
                readOnlyBanner.style.borderColor = 'rgba(16, 185, 129, 0.2)';
            } else {
                // Restricted permissions for Business_User role
                if (tabBtnAdmin) tabBtnAdmin.classList.add('hidden');
                tabLedgerReadonlyBanner.classList.remove('hidden');

                // Lock Tab 3 forms, deletes and document mutations
                formAdminLock.classList.remove('hidden');
                docAdminUploader.classList.add('hidden');
                docUserNotice.classList.remove('hidden');
                btnSaveSettings.classList.add('hidden');

                if (adminOnlyControls) {
                    adminOnlyControls.classList.add('hidden');
                    adminOnlyControls.hidden = true;
                    adminOnlyControls.style.display = 'none';
                }
                targetDateInput.hidden = true;
                targetDateInput.disabled = true;
                btnRecalculate.hidden = true;
                btnRecalculate.disabled = true;

                clearSelectedUploadFile();

                document.querySelectorAll('.admin-only-input').forEach(input => {
                    input.readOnly = true;
                    input.disabled = true;
                    input.style.background = 'rgba(255,255,255,0.02)';
                    input.style.borderStyle = 'dashed';
                    input.style.color = 'var(--color-text-muted)';
                });

                readOnlyBanner.innerText = 'User View (Read-Only)';
                readOnlyBanner.style.background = 'rgba(99, 102, 241, 0.05)';
                readOnlyBanner.style.color = 'var(--color-text-muted)';
                readOnlyBanner.style.borderColor = 'rgba(99, 102, 241, 0.1)';
            }

            // Setup SSE stream for updates
            setupCapexSseStream();

            // Sync tab switching
            switchTab(activeTab);
        } else {
            loginScreen.classList.remove('hidden');
            appContainer.classList.add('hidden');
            userProfileBadge.classList.add('hidden');
            tabBtnAdmin.classList.add('hidden');

            localStorage.removeItem('authToken');
            localStorage.removeItem('adminToken');
            localStorage.removeItem('currentUser');

            // Close SSE stream on logout
            if (capexEventSource) {
                capexEventSource.close();
                capexEventSource = null;
            }
        }
    }

    // --- SSE CLIENT SYNCHRONIZATION ---
    function setupCapexSseStream() {
        if (capexEventSource) {
            capexEventSource.close();
            capexEventSource = null;
        }
        if (!authToken) return;

        console.log('📡 Subscribing to live Capex updates SSE stream...');
        // Fallback for mock token, do not open real SSE if it's the offline demo token
        if (authToken === 'mock-admin-token' || authToken === 'mock-user-token') {
            console.log('💡 Demo Mode token: SSE stream connection bypassed.');
            return;
        }

        capexEventSource = new EventSource('/api/capex-ledger/stream');
        
        capexEventSource.addEventListener('message', (e) => {
            try {
                const payload = JSON.parse(e.data);
                console.log('🔔 [SSE] Received capex change notification:', payload);
                
                // Highlight row or reload dynamically
                if (activeTab === 'tab-capex') {
                    loadCapexInvoices();
                }
                // Recalculate financial reports if Daily Ops is open
                if (activeTab === 'tab-daily-ops') {
                    loadFinancialReports();
                }
            } catch (err) {
                console.error('Error handling SSE message payload:', err);
            }
        });

        capexEventSource.addEventListener('error', (err) => {
            console.warn('⚠️ SSE stream connection failed, server may be restarting.', err);
        });
    }

    // --- FINANCIAL REPORTS Synthesis Loader ---
    async function loadFinancialReports() {
        const startDateEl = document.getElementById('report-start-date');
        const endDateEl = document.getElementById('report-end-date');

        if (!startDateEl || !endDateEl) return;

        const startDate = startDateEl.value;
        const endDate = endDateEl.value;

        if (!startDate || !endDate) return;

        const pnlRangeLabel = document.getElementById('report-pnl-range');
        const alAsOnLabel = document.getElementById('report-al-as-on');
        
        if (pnlRangeLabel) pnlRangeLabel.textContent = `${startDate} to ${endDate}`;
        if (alAsOnLabel) alAsOnLabel.textContent = `As on ${endDate}`;

        try {
            const data = await safeFetchJson(`/api/reports/financials?startDate=${startDate}&endDate=${endDate}`, {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });

            if (data.success) {
                const pnl = data.pnl;
                const al = data.assetsLiabilities;

                // Update Profit & Loss Table values
                document.getElementById('report-gross-rev').textContent = formatMoney(pnl.grossRevenue);
                document.getElementById('report-opex-feed').textContent = formatMoney(pnl.feed);
                document.getElementById('report-opex-travel').textContent = formatMoney(pnl.travel);
                document.getElementById('report-opex-lease').textContent = formatMoney(pnl.lease);
                document.getElementById('report-opex-rent').textContent = formatMoney(pnl.rent);
                document.getElementById('report-opex-interest').textContent = formatMoney(pnl.interestAccrued);
                document.getElementById('report-opex-wholesale').textContent = formatMoney(pnl.wholesaleFlipsCost);
                document.getElementById('report-opex-misc').textContent = formatMoney(pnl.misc);

                const netProfitEl = document.getElementById('report-net-profit');
                netProfitEl.textContent = formatMoney(pnl.netProfit);
                if (pnl.netProfit > 0) {
                    netProfitEl.style.color = 'var(--accent-success)';
                    netProfitEl.style.fontWeight = 'bold';
                } else if (pnl.netProfit < 0) {
                    netProfitEl.style.color = 'var(--accent-danger)';
                    netProfitEl.style.fontWeight = 'bold';
                } else {
                    netProfitEl.style.color = '#fff';
                    netProfitEl.style.fontWeight = 'normal';
                }

                // Update Assets & Liabilities Table values
                document.getElementById('report-asset-cash').textContent = formatMoney(al.cashBalance);
                document.getElementById('report-asset-quails').textContent = formatMoney(al.quailStock);
                document.getElementById('report-asset-eggs').textContent = formatMoney(al.eggInventory);
                document.getElementById('report-asset-equipment').textContent = formatMoney(al.equipmentAssets);
                document.getElementById('report-asset-misc').textContent = formatMoney(al.miscAssets);

                document.getElementById('report-liab-principal').textContent = formatMoney(al.remainingPrincipal);
                document.getElementById('report-liab-interest').textContent = formatMoney(al.accruedInterest);
                document.getElementById('report-liab-misc').textContent = formatMoney(al.miscLiabilities);

                // Net balance sheet math: (Assets) - (Liabilities)
                const netAl = (al.cashBalance + al.quailStock + al.eggInventory + al.equipmentAssets + al.miscAssets) - 
                              (al.remainingPrincipal + al.accruedInterest + al.miscLiabilities);

                const netAlEl = document.getElementById('report-al-net');
                netAlEl.textContent = formatMoney(netAl);
                if (netAl > 0) {
                    netAlEl.style.color = 'var(--accent-success)';
                    netAlEl.style.fontWeight = 'bold';
                } else if (netAl < 0) {
                    netAlEl.style.color = 'var(--accent-danger)';
                    netAlEl.style.fontWeight = 'bold';
                } else {
                    netAlEl.style.color = '#fff';
                    netAlEl.style.fontWeight = 'normal';
                }
            }
        } catch (err) {
            console.error('Failed to load financial reports:', err);
        }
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
                        const missingDetail = status.errorMessage || 'transactions, admin_config, documents, profiles, daily_operations, capex_invoices';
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
                    
                    // Dynamically customize the banner content depending on whether Supabase URL was supplied
                    if (status.connectionConfig && status.connectionConfig.supabaseUrl) {
                        dbAlertBanner.querySelector('h3').innerText = 'Supabase Cloud Connection Failed — Running in Demo Mode';
                        dbAlertBanner.querySelector('p').innerHTML = `The backend could not connect to your Supabase Cloud project at <strong>${status.connectionConfig.supabaseUrl}</strong>. We have activated an <strong>In-Memory Demo Database</strong> with sample transactions so you can test all features immediately!<br><br><small style="opacity: 0.8; font-weight: 500;">Connection Error: ${status.errorMessage || 'Verify your API keys'}</small>`;
                        
                        const instructions = dbAlertBanner.querySelector('.db-setup-instructions');
                        instructions.innerHTML = `
                            <p class="instructions-title">To connect your Supabase Cloud database:</p>
                            <ol>
                                <li>Ensure the environment variables <code>SUPABASE_URL</code> and <code>SUPABASE_KEY</code> are correctly configured in your cloud deployment dashboard (e.g. Render, Heroku, Vercel).</li>
                                <li>Verify that your Supabase project is active and not paused.</li>
                                <li>Confirm that the database schema is initialized by running the contents of <code>db/schema.sql</code> in your Supabase SQL Editor.</li>
                            </ol>
                        `;
                    } else {
                        dbAlertBanner.querySelector('h3').innerText = 'PostgreSQL Connection Failed — Running in Demo Mode';
                        dbAlertBanner.querySelector('p').innerHTML = `The backend could not connect to your local PostgreSQL server on port 5432. We have activated an <strong>In-Memory Demo Database</strong> with sample transactions so you can test all features and calculations immediately!`;
                        
                        const instructions = dbAlertBanner.querySelector('.db-setup-instructions');
                        instructions.innerHTML = `
                            <p class="instructions-title">To connect your local database:</p>
                            <ol>
                                <li>Ensure PostgreSQL service is running on your machine.</li>
                                <li>Create a database named <code>eggtracker</code> in PostgreSQL.</li>
                                <li>Initialize the tables using: <code>psql -U postgres -d eggtracker -f db/schema.sql</code></li>
                                <li>Update database credentials in the <code>.env</code> file at the project root, then restart the server.</li>
                            </ol>
                        `;
                    }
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
            const data = await safeFetchJson('/api/admin/config', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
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

    // 3. Save Agreement Configurations (Admin Only)
    async function saveAdminConfig() {
        if (!currentUser || currentUser.role !== 'Admin') {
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
                    'Authorization': `Bearer ${getAuthToken()}`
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

    // 4. Load Transaction Listings (Tab 3)
    async function loadTransactions() {
        txLoadingIndicator.classList.remove('hidden');
        txEmptyState.classList.add('hidden');
        txList.innerHTML = '';

        try {
            const data = await safeFetchJson('/api/transactions', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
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

                    const canDelete = currentUser && currentUser.role === 'Admin';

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
                            ${canDelete ? `
                            <button class="btn-delete-tx" data-id="${tx.id}" title="Delete Transaction">
                                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>
                                </svg>
                            </button>
                            ` : ''}
                        </div>
                    `;

                    if (canDelete) {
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

    // 5. Delete a Transaction (Admin Only)
    async function deleteTransaction(id) {
        if (!currentUser || currentUser.role !== 'Admin') {
            alert('Access denied. Administrator session is required.');
            return;
        }

        if (!confirm('Are you sure you want to delete this transaction? All interest calculations will be retroactively adjusted.')) {
            return;
        }

        try {
            await safeFetchJson(`/api/transactions/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });

            await loadTransactions();
            await fetchAndCalculateLedger();
        } catch (err) {
            console.error('Failed to execute delete API request:', err);
            alert(`Delete failed: ${err.message}`);
        }
    }

    // 6. Fetch Ledger Calculations (Tab 3)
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
            const data = await safeFetchJson(url, {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });

            updateKpis(data.summary);
            updateInstallmentCard(data.summary.installmentEstimation);
            populateLedgerTable(data.ledger);
            renderChart(data.ledger);
        } catch (err) {
            console.error('Failed to generate calculations:', err);
            ledgerTableBody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align: center; color: var(--accent-danger); padding: 2rem;">
                        <strong>Calculation Error:</strong> ${err.message || 'Failed to process interest mathematical loop.'}
                    </td>
                </tr>
            `;
        }
    }

    // 7. Load Uploaded Documents Vault (Tab 3 Footer)
    async function loadDocuments() {
        docLoading.classList.remove('hidden');
        docEmptyState.classList.add('hidden');
        docGrid.innerHTML = '';

        try {
            const data = await safeFetchJson('/api/documents', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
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

            const canDelete = currentUser && currentUser.role === 'Admin';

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
                    ${canDelete ? `
                    <button class="btn-doc-delete" data-id="${doc.id}" title="Remove Document">
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 15px; height: 15px;">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                    ` : ''}
                </div>
            `;

            div.querySelector('.btn-doc-preview').addEventListener('click', (e) => {
                const btn = e.currentTarget;
                const url = btn.getAttribute('data-url');
                const name = btn.getAttribute('data-name');
                openPreviewModal(url, name);
            });

            if (canDelete) {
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

    // 10. Upload File (Admin Only)
    async function uploadDocument(file, category) {
        if (!currentUser || currentUser.role !== 'Admin') return;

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
                    'Authorization': `Bearer ${getAuthToken()}`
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

    // 11. Delete Document (Admin Only)
    async function deleteDocument(id) {
        if (!currentUser || currentUser.role !== 'Admin') return;

        if (!confirm('Are you sure you want to delete this business document? This action is irreversible.')) {
            return;
        }

        try {
            await safeFetchJson(`/api/documents/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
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

    // --- TAB 1: UPGRADED DAILY OPERATIONS ENGINE ---

    // 1. Load Shops List
    async function loadShopsList() {
        try {
            const data = await safeFetchJson('/api/shops', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            shopsList = data.shops || [];
            renderShops();
            updateWizardShopsDropdown();
        } catch (err) {
            console.error('Failed to load shops:', err);
        }
    }

    // Render registered shops list in Shop Manager
    function renderShops() {
        shopsRegistryContainer.innerHTML = '';
        if (shopsList.length === 0) {
            shopsRegistryContainer.innerHTML = `<p style="font-size: 0.75rem; color: var(--color-text-muted); text-align: center; padding: 1rem 0;">No shops registered yet. Use form above.</p>`;
            return;
        }

        shopsList.forEach(shop => {
            const card = document.createElement('div');
            card.className = 'shop-item-card';
            
            const canDelete = currentUser && currentUser.role === 'Admin';
            const isOwner = shop.user_id === (currentUser ? currentUser.id : null);
            const showDelete = canDelete || isOwner;

            card.innerHTML = `
                <div class="shop-item-info">
                    <span class="shop-item-name">${shop.name}</span>
                    <div class="shop-item-details">
                        <span class="shop-type-tag ${shop.type.toLowerCase()}">${shop.type}</span>
                        <span>₹${parseFloat(shop.custom_egg_rate).toFixed(2)}/egg</span>
                        ${shop.phone ? `<span>📞 ${shop.phone}</span>` : ''}
                    </div>
                </div>
                <div class="shop-item-actions">
                    <button class="btn-inline-action btn-edit-shop" data-id="${shop.id}" title="Edit Shop Details">✏️</button>
                    ${showDelete ? `
                    <button class="btn-inline-action delete btn-delete-shop" data-id="${shop.id}" title="Remove Shop">🗑️</button>
                    ` : ''}
                </div>
            `;

            card.querySelector('.btn-edit-shop').addEventListener('click', () => editShop(shop));
            if (showDelete) {
                card.querySelector('.btn-delete-shop').addEventListener('click', () => deleteShop(shop.id, shop.name));
            }

            shopsRegistryContainer.appendChild(card);
        });
    }

    // Populate dropdown inside Daily Wizard
    function updateWizardShopsDropdown() {
        // Keep the default first option
        const currentSelectedVal = wizardShopSelect.value;
        wizardShopSelect.innerHTML = `<option value="" disabled>Choose a customer shop...</option>`;
        
        shopsList.forEach(shop => {
            const opt = document.createElement('option');
            opt.value = shop.id;
            opt.textContent = `${shop.name} (${shop.type} - ₹${parseFloat(shop.custom_egg_rate).toFixed(2)}/egg)`;
            wizardShopSelect.appendChild(opt);
        });

        // Maintain selection if possible
        if (currentSelectedVal && shopsList.some(s => s.id === parseInt(currentSelectedVal))) {
            wizardShopSelect.value = currentSelectedVal;
        } else {
            wizardShopSelect.value = '';
        }
    }

    // Enter Shop Edit Mode
    function editShop(shop) {
        shopIdInput.value = shop.id;
        shopName.value = shop.name;
        shopType.value = shop.type;
        shopDefaultRate.value = shop.custom_egg_rate;
        shopPhone.value = shop.phone || '';
        
        btnSaveShop.textContent = 'Update Shop';
        btnCancelShopEdit.classList.remove('hidden');
    }

    // Cancel Shop Edit Mode
    function cancelShopEdit() {
        shopIdInput.value = '';
        shopName.value = '';
        shopType.value = 'Regular';
        shopDefaultRate.value = '';
        shopPhone.value = '';
        
        btnSaveShop.textContent = 'Save Shop';
        btnCancelShopEdit.classList.add('hidden');
    }

    // Delete Shop
    async function deleteShop(id, name) {
        if (!confirm(`Are you sure you want to delete shop "${name}"? This will delete all associated sales history.`)) {
            return;
        }
        try {
            await safeFetchJson(`/api/shops/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            loadShopsList();
            loadEggSalesList(); // Reload sales since deletion cascades
            loadFinancialReports();
        } catch (err) {
            alert('Failed to delete shop: ' + err.message);
        }
    }

    // 2. Load Sales List
    async function loadEggSalesList() {
        try {
            const data = await safeFetchJson('/api/daily-egg-sales', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            salesList = data.daily_egg_sales || [];
            renderEggSalesTable();
            renderCalendarGrid();
            updatePnLStats();
        } catch (err) {
            console.error('Failed to load egg sales:', err);
        }
    }

    // Render Egg Sales detailed table
    function renderEggSalesTable() {
        wizardSalesTableBody.innerHTML = '';
        salesHistoryCount.innerText = `${salesList.length} entry${salesList.length === 1 ? '' : 's'}`;

        if (salesList.length === 0) {
            wizardSalesTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--color-text-muted); padding: 1.5rem 0;">No sales logged.</td></tr>`;
            return;
        }

        // Sort descending by date
        const sorted = [...salesList].sort((a, b) => new Date(b.date) - new Date(a.date));

        sorted.forEach(sale => {
            const tr = document.createElement('tr');
            
            // Find shop name
            const shop = shopsList.find(s => s.id === sale.shop_id);
            const shopNameStr = shop ? shop.name : 'Unknown Shop';

            const canDelete = currentUser && currentUser.role === 'Admin';
            const isOwner = sale.user_id === (currentUser ? currentUser.id : null);
            const showDelete = canDelete || isOwner;

            tr.innerHTML = `
                <td><strong>${formatDateLocal(new Date(sale.date))}</strong></td>
                <td><span title="${shopNameStr}">${shopNameStr}</span></td>
                <td class="text-right">${sale.eggs_sold}</td>
                <td class="text-right" style="color: var(--accent-success); font-weight: 600;">₹${parseFloat(sale.total_revenue).toFixed(2)}</td>
                <td style="text-align: right;">
                    ${showDelete ? `
                    <button class="btn-inline-action delete btn-delete-sale" data-id="${sale.id}">🗑️</button>
                    ` : '<span style="font-size:0.6rem; color:var(--color-text-muted);">Locked</span>'}
                </td>
            `;

            if (showDelete) {
                tr.querySelector('.btn-delete-sale').addEventListener('click', async () => {
                    if (confirm('Delete this egg sales record?')) {
                        try {
                            await safeFetchJson(`/api/daily-egg-sales/${sale.id}`, {
                                method: 'DELETE',
                                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
                            });
                            loadEggSalesList();
                            loadFinancialReports();
                        } catch (err) {
                            alert('Failed to delete sale record: ' + err.message);
                        }
                    }
                });
            }

            wizardSalesTableBody.appendChild(tr);
        });
    }

    // 3. Load Opex List
    async function loadOpexList() {
        try {
            const data = await safeFetchJson('/api/daily-opex', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            opexList = data.daily_opex || [];
            renderOpexTable();
            renderCalendarGrid();
            updatePnLStats();
        } catch (err) {
            console.error('Failed to load opex list:', err);
        }
    }

    // Render Opex detailed table
    function renderOpexTable() {
        wizardOpexTableBody.innerHTML = '';
        opexHistoryCount.innerText = `${opexList.length} entry${opexList.length === 1 ? '' : 's'}`;

        if (opexList.length === 0) {
            wizardOpexTableBody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--color-text-muted); padding: 1.5rem 0;">No opex logged.</td></tr>`;
            return;
        }

        // Sort descending by date
        const sorted = [...opexList].sort((a, b) => new Date(b.date) - new Date(a.date));

        sorted.forEach(op => {
            const tr = document.createElement('tr');
            const canDelete = currentUser && currentUser.role === 'Admin';
            const isOwner = op.user_id === (currentUser ? currentUser.id : null);
            const showDelete = canDelete || isOwner;

            tr.innerHTML = `
                <td><strong>${formatDateLocal(new Date(op.date))}</strong></td>
                <td><span class="user-badge business_user" style="font-size: 0.65rem; padding: 1px 4px; text-transform: uppercase;">${op.category}</span></td>
                <td class="text-right" style="color: var(--accent-danger); font-weight: 600;">₹${parseFloat(op.amount).toFixed(2)}</td>
                <td style="text-align: right;">
                    ${showDelete ? `
                    <button class="btn-inline-action delete btn-delete-opex" data-id="${op.id}">🗑️</button>
                    ` : '<span style="font-size:0.6rem; color:var(--color-text-muted);">Locked</span>'}
                </td>
            `;

            if (showDelete) {
                tr.querySelector('.btn-delete-opex').addEventListener('click', async () => {
                    if (confirm('Delete this expenditure record?')) {
                        try {
                            await safeFetchJson(`/api/daily-opex/${op.id}`, {
                                method: 'DELETE',
                                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
                            });
                            loadOpexList();
                            loadFinancialReports();
                        } catch (err) {
                            alert('Failed to delete opex record: ' + err.message);
                        }
                    }
                });
            }

            wizardOpexTableBody.appendChild(tr);
        });
    }

    // 4. Update Stats & KPI cards (Tab 1 Top Row)
    function updatePnLStats() {
        const year = calendarCurrentDate.getFullYear();
        const month = calendarCurrentDate.getMonth(); // 0-11

        // Filter sales and opex for target month
        const monthSales = salesList.filter(s => {
            const d = new Date(s.date);
            return d.getFullYear() === year && d.getMonth() === month;
        });

        const monthOpex = opexList.filter(o => {
            const d = new Date(o.date);
            return d.getFullYear() === year && d.getMonth() === month;
        });

        // Compute sums
        let totalRev = 0;
        let totalEggs = 0;
        let totalOpexAmt = 0;

        monthSales.forEach(s => {
            totalRev += parseFloat(s.total_revenue);
            totalEggs += parseInt(s.eggs_sold);
        });

        monthOpex.forEach(o => {
            totalOpexAmt += parseFloat(o.amount);
        });

        const netBalance = totalRev - totalOpexAmt;

        // Render values
        pnlStatRevenue.innerText = formatMoney(totalRev);
        pnlStatEggs.innerText = `${totalEggs.toLocaleString()} quail eggs sold`;
        pnlStatOpex.innerText = formatMoney(totalOpexAmt);
        pnlStatNet.innerText = formatMoney(netBalance);
        
        pnlStatNet.className = 'kpi-value';
        if (netBalance > 0) {
            pnlStatNet.style.color = 'var(--accent-success)';
            pnlStatNetSub.innerText = 'Surplus net cash inflow';
            pnlStatNetSub.style.color = 'var(--accent-success)';
        } else if (netBalance < 0) {
            pnlStatNet.style.color = 'var(--accent-danger)';
            pnlStatNetSub.innerText = 'Deficit net cash outflow';
            pnlStatNetSub.style.color = 'var(--accent-danger)';
        } else {
            pnlStatNet.style.color = '#fff';
            pnlStatNetSub.innerText = 'Zero net cash balance';
            pnlStatNetSub.style.color = 'var(--color-text-muted)';
        }
    }

    // 5. Render Operational Calendar Grid
    function renderCalendarGrid() {
        calendarDaysGrid.innerHTML = '';

        const year = calendarCurrentDate.getFullYear();
        const month = calendarCurrentDate.getMonth();

        // Update Header Label
        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        calendarMonthYear.innerText = `${monthNames[month]} ${year}`;

        // Get details of month
        const firstDayIndex = new Date(year, month, 1).getDay(); // 0 (Sun) to 6 (Sat)
        const totalDays = new Date(year, month + 1, 0).getDate(); // e.g., 30 or 31

        // 5a. Render empty prefix spaces
        for (let i = 0; i < firstDayIndex; i++) {
            const space = document.createElement('div');
            space.className = 'calendar-day empty p-1 sm:p-3 text-xs sm:text-sm';
            calendarDaysGrid.appendChild(space);
        }

        // 5b. Render days of the month
        for (let day = 1; day <= totalDays; day++) {
            const dayBox = document.createElement('div');
            dayBox.className = 'calendar-day p-1 sm:p-3 text-xs sm:text-sm';
            
            // Format target date YYYY-MM-DD
            const mStr = String(month + 1).padStart(2, '0');
            const dStr = String(day).padStart(2, '0');
            const dateStr = `${year}-${mStr}-${dStr}`;

            // Check sales and opex logs for this specific date string
            const daySales = salesList.filter(s => formatDateLocal(new Date(s.date)) === dateStr);
            const dayOpex = opexList.filter(o => formatDateLocal(new Date(o.date)) === dateStr);

            let dayRevenue = 0;
            let dayOpexAmt = 0;

            daySales.forEach(s => dayRevenue += parseFloat(s.total_revenue));
            dayOpex.forEach(o => dayOpexAmt += parseFloat(o.amount));

            const netCashFlow = dayRevenue - dayOpexAmt;

            // Apply style classes
            if (daySales.length === 0 && dayOpex.length === 0) {
                dayBox.classList.add('missed');
                dayBox.innerHTML = `
                    <span class="day-number">${day}</span>
                    <span class="day-amount" style="color: var(--color-text-muted); font-size: 0.55rem;">Missed</span>
                `;
            } else {
                if (netCashFlow > 0) {
                    dayBox.classList.add('green');
                    dayBox.innerHTML = `
                        <span class="day-number">${day}</span>
                        <span class="day-amount">+₹${netCashFlow.toFixed(0)}</span>
                    `;
                } else if (netCashFlow < 0) {
                    dayBox.classList.add('red');
                    dayBox.innerHTML = `
                        <span class="day-number">${day}</span>
                        <span class="day-amount">-₹${Math.abs(netCashFlow).toFixed(0)}</span>
                    `;
                } else {
                    dayBox.classList.add('amber');
                    dayBox.innerHTML = `
                        <span class="day-number">${day}</span>
                        <span class="day-amount">₹0</span>
                    `;
                }
            }

            // Click listener: auto-select day for entry logging
            dayBox.addEventListener('click', () => {
                wizardDate.value = dateStr;
                wizardDate.classList.add('highlight-flash');
                setTimeout(() => wizardDate.classList.remove('highlight-flash'), 1000);
            });

            calendarDaysGrid.appendChild(dayBox);
        }
    }

    // --- TAB 2: CAPITAL EXPENDITURES ENGINE (MAKER-CHECKER) ---
    async function verifyCapex(id, status) {
        try {
            await safeFetchJson(`/api/capex-ledger/${id}/verify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({ workflow_status: status })
            });
            alert(`Expenditure successfully ${status === 'Approved' ? 'approved and capitalized' : 'rejected'}!`);
            await loadCapexInvoices();
            // Automatically refresh reporting stats on changes
            if (activeTab === 'tab-daily-ops') {
                loadFinancialReports();
            }
        } catch (err) {
            alert('Failed to verify capex entry: ' + err.message);
        }
    }

    async function deleteCapex(id) {
        if (!confirm('Are you sure you want to delete this capex entry?')) {
            return;
        }
        try {
            await safeFetchJson(`/api/capex-ledger/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            alert('Capex entry deleted successfully!');
            await loadCapexInvoices();
            if (activeTab === 'tab-daily-ops') {
                loadFinancialReports();
            }
        } catch (err) {
            alert('Failed to delete capex entry: ' + err.message);
        }
    }

    async function loadCapexInvoices() {
        const capexTableBody = document.getElementById('capex-table-body');
        const capexCount = document.getElementById('capex-count');
        capexTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:2rem;">Loading capex logs...</td></tr>`;

        try {
            const data = await safeFetchJson('/api/capex-ledger', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            capexTableBody.innerHTML = '';

            if (data.capex_ledger && data.capex_ledger.length > 0) {
                capexCount.innerText = `${data.capex_ledger.length} item${data.capex_ledger.length === 1 ? '' : 's'}`;

                data.capex_ledger.forEach(item => {
                    const tr = document.createElement('tr');
                    tr.setAttribute('data-id', item.id);

                    // Comments / Invoice column content
                    let invoiceContent = '';
                    if (item.file_url) {
                        invoiceContent = `
                            <a href="${item.file_url}" target="_blank" class="btn-doc-download" title="View Invoice File" style="display:inline-flex; vertical-align:middle; margin-left:0.5rem; color: var(--accent-info); background: rgba(99, 102, 241, 0.1); padding: 4px; border-radius: 4px;">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                                </svg>
                            </a>`;
                    }
                    const commentsStr = item.maker_comments ? `<span style="font-size:0.8rem; word-break:break-word;">${item.maker_comments}</span>` : `<span style="color:var(--color-text-muted); font-style:italic; font-size:0.75rem;">No comments</span>`;
                    const commentsInvoiceHtml = `<div style="display:flex; align-items:center; gap:0.25rem; flex-wrap:wrap;">${commentsStr}${invoiceContent}</div>`;

                    // Status column content
                    let statusBadge = '';
                    if (item.workflow_status === 'Approved') {
                        statusBadge = `<span class="status-badge approved">Approved</span>`;
                    } else if (item.workflow_status === 'Rejected') {
                        statusBadge = `<span class="status-badge rejected">Rejected</span>`;
                    } else {
                        statusBadge = `<span class="status-badge pending">Pending</span>`;
                    }

                    // Validation column content
                    const isValid = item.workflow_status === 'Approved';
                    const validationHtml = `<div class="validation-indicator ${isValid ? 'valid' : 'invalid'}">${isValid ? '✔️' : '❌'}</div>`;

                    // Actions column content
                    let actionsHtml = '';
                    const isPending = item.workflow_status === 'Data Entry - Done';
                    const isAdmin = currentUser && currentUser.role === 'Admin';

                    if (isAdmin) {
                        if (isPending) {
                            actionsHtml += `
                                <button class="btn btn-primary btn-accept-capex" data-id="${item.id}" style="height:26px; padding:0 0.5rem; font-size:0.7rem; border-radius:4px; font-weight:600; margin-right:4px; background:var(--accent-success); border-color:rgba(16,185,129,0.2); color:#fff; display:inline-flex; align-items:center;">Accept</button>
                                <button class="btn btn-primary btn-reject-capex" data-id="${item.id}" style="height:26px; padding:0 0.5rem; font-size:0.7rem; border-radius:4px; font-weight:600; margin-right:4px; background:var(--accent-danger); border-color:rgba(239,68,68,0.2); color:#fff; display:inline-flex; align-items:center;">Reject</button>
                            `;
                        }
                        actionsHtml += `
                            <button class="btn-inline-action delete btn-delete-capex" data-id="${item.id}" title="Delete Capex Record" style="padding:4px 6px; font-size:0.8rem; display:inline-flex; align-items:center;">🗑️</button>
                        `;
                    } else {
                        actionsHtml += `<span style="font-size: 0.72rem; color: var(--color-text-muted); font-style:italic;">Protected</span>`;
                    }

                    tr.innerHTML = `
                        <td><strong>${formatDateLocal(new Date(item.date))}</strong></td>
                        <td><span class="user-badge business_user" style="font-size:0.7rem;text-transform:uppercase; padding: 2px 6px;">${item.category}</span></td>
                        <td class="text-right" style="font-weight: 700; color: var(--accent-secondary); font-size: 0.85rem;">${formatMoney(item.amount)}</td>
                        <td>${commentsInvoiceHtml}</td>
                        <td>${statusBadge}</td>
                        <td style="text-align: center;">${validationHtml}</td>
                        <td style="text-align: right; white-space: nowrap;">${actionsHtml}</td>
                    `;

                    // Attach action event listeners
                    const acceptBtn = tr.querySelector('.btn-accept-capex');
                    const rejectBtn = tr.querySelector('.btn-reject-capex');
                    const deleteBtn = tr.querySelector('.btn-delete-capex');

                    if (acceptBtn) {
                        acceptBtn.addEventListener('click', async (e) => {
                            const id = e.currentTarget.getAttribute('data-id');
                            await verifyCapex(id, 'Approved');
                        });
                    }
                    if (rejectBtn) {
                        rejectBtn.addEventListener('click', async (e) => {
                            const id = e.currentTarget.getAttribute('data-id');
                            await verifyCapex(id, 'Rejected');
                        });
                    }
                    if (deleteBtn) {
                        deleteBtn.addEventListener('click', async (e) => {
                            const id = e.currentTarget.getAttribute('data-id');
                            await deleteCapex(id);
                        });
                    }

                    capexTableBody.appendChild(tr);
                });
            } else {
                capexCount.innerText = '0 items';
                capexTableBody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--color-text-muted); padding: 3rem;">No capital expenditures logged yet.</td></tr>`;
            }
        } catch (err) {
            console.error('loadCapexInvoices error:', err);
            capexTableBody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--accent-danger); padding:2rem;">Failed to load capex ledger: ${err.message}</td></tr>`;
        }
    }

    // --- TAB 4: ADMIN USER ACCESS ENGINE ---
    async function loadAdminUsers() {
        const usersList = document.getElementById('admin-users-list');
        const usersCount = document.getElementById('admin-users-count');
        if (!usersList) return;
        usersList.innerHTML = `<tr><td colspan="4" class="text-right" style="text-align:center;">Loading users profiles...</td></tr>`;

        try {
            const data = await safeFetchJson('/api/admin/users', {
                headers: { 'Authorization': `Bearer ${getAuthToken()}` }
            });
            usersList.innerHTML = '';

            if (data.users && data.users.length > 0) {
                usersCount.innerText = `${data.users.length} profile${data.users.length === 1 ? '' : 's'}`;

                data.users.forEach(user => {
                    const tr = document.createElement('tr');
                    
                    // Don't show delete button on yourself
                    const isSelf = currentUser && currentUser.email === user.email;
                    
                    tr.innerHTML = `
                        <td><strong>${user.username}</strong></td>
                        <td>${user.email}</td>
                        <td><span class="user-badge ${user.role.toLowerCase()}">${user.role}</span></td>
                        <td style="text-align: right;">
                            <div class="action-buttons-group" style="justify-content: flex-end;">
                                <button class="btn-inline-action btn-reset-user-pw" data-id="${user.id}" data-username="${user.username}" title="Change user password">
                                    🔑
                                </button>
                                ${!isSelf ? `
                                <button class="btn-inline-action delete btn-delete-user" data-id="${user.id}" data-username="${user.username}" title="Delete access account">
                                    🗑️
                                </button>
                                ` : '<span style="font-size:0.7rem; color:var(--accent-success); font-weight:600; padding-right:8px;">You</span>'}
                            </div>
                        </td>
                    `;

                    // Reset User Password
                    tr.querySelector('.btn-reset-user-pw').addEventListener('click', async () => {
                        const newPassword = prompt(`Enter new password for '${user.username}' (Minimum 6 characters):`);
                        if (newPassword === null) return;
                        if (newPassword.trim().length < 6) {
                            alert('Password must be at least 6 characters long.');
                            return;
                        }
                        try {
                            await safeFetchJson('/api/admin/users/reset-password', {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${getAuthToken()}`
                                },
                                body: JSON.stringify({ userId: user.id, newPassword: newPassword.trim() })
                            });
                            alert(`Password for user '${user.username}' updated successfully!`);
                        } catch (err) {
                            alert('Failed to reset user password: ' + err.message);
                        }
                    });

                    // Delete User Profile
                    const delBtn = tr.querySelector('.btn-delete-user');
                    if (delBtn) {
                        delBtn.addEventListener('click', async () => {
                            if (confirm(`Are you sure you want to completely delete user '${user.username}'?`)) {
                                try {
                                    await safeFetchJson(`/api/admin/users/${user.id}`, {
                                        method: 'DELETE',
                                        headers: { 'Authorization': `Bearer ${getAuthToken()}` }
                                    });
                                    loadAdminUsers();
                                } catch (err) {
                                    alert('Failed to delete user account: ' + err.message);
                                }
                            }
                        });
                    }

                    usersList.appendChild(tr);
                });
            } else {
                usersCount.innerText = '0 profiles';
                usersList.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--color-text-muted); padding: 1.5rem;">No other user profiles registered.</td></tr>`;
            }
        } catch (err) {
            usersList.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--accent-danger);">Failed to load profiles: ${err.message}</td></tr>`;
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
        if (!ledger || ledger.length === 0) {
            ledgerTableBody.innerHTML = '';
            ledgerCardsMobile.innerHTML = '';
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

        let tableHtml = '';
        let cardsHtml = '';

        ledger.forEach(row => {
            // 1. Accumulate Desktop Table Row HTML
            tableHtml += `
                <tr>
                    <td><strong>${row.date}</strong></td>
                    <td class="text-right">${formatMoney(row.basePrincipal)}</td>
                    <td class="text-right" style="color: var(--accent-warning); font-family: monospace;">₹${row.dailyInterestAccrued.toFixed(4)}</td>
                    <td class="text-right" style="color: var(--accent-warning);">${formatMoney(row.cumulativeInterestAccrued)}</td>
                    <td class="text-right" style="font-weight: 700; color: var(--accent-primary);">${formatMoney(row.totalOutstandingLiability)}</td>
                </tr>
            `;

            // 2. Accumulate Mobile Collapsible Card HTML
            cardsHtml += `
                <div class="mobile-ledger-card">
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
                </div>
            `;
        });

        ledgerTableBody.innerHTML = tableHtml;
        ledgerCardsMobile.innerHTML = cardsHtml;
    }

    // Setup event delegation for mobile ledger card collapsible toggles
    if (ledgerCardsMobile) {
        ledgerCardsMobile.addEventListener('click', (e) => {
            const card = e.target.closest('.mobile-ledger-card');
            if (card) {
                const details = card.querySelector('.mobile-ledger-card-details');
                const isExpanded = card.classList.toggle('expanded');
                if (details) {
                    if (isExpanded) {
                        details.classList.remove('hidden');
                    } else {
                        details.classList.add('hidden');
                    }
                }
            }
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
        const chartCanvas = document.getElementById('ledger-chart');
        if (!chartCanvas) return;
        const ctx = chartCanvas.getContext('2d');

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

    // --- FORM INTERACTIVE SUBMISSIONS ---

    // 1. Secure Authentication portal login form
    const loginForm = document.getElementById('login-form');
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('login-email').value.trim();
        const password = document.getElementById('login-pass').value;

        // Try client-side Supabase Auth if initialized
        if (supabase) {
            try {
                const { data, error } = await supabase.auth.signInWithPassword({ email: username, password });
                if (error) throw error;
                localStorage.removeItem('loggedOut');
                // Client-side session and UI state will be updated via onAuthStateChange listener
                return;
            } catch (err) {
                console.warn('⚠️ Client-side Supabase authentication failed. Trying backend API proxy...', err.message);
            }
        }

        try {
            const data = await safeFetchJson('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });

            localStorage.setItem('authToken', data.token);
            localStorage.setItem('currentUser', JSON.stringify(data.user));
            localStorage.removeItem('loggedOut');

            activeTab = data.user.role === 'Admin' ? 'tab-ledger' : 'tab-daily-ops';
            updateUIState(true);
        } catch (err) {
            console.error('Login action error:', err);
            alert(`Login failed: ${err.message}`);
        }
    });

    // Hardened Demo Login Helper Fields
    const quickAdminBtn = document.getElementById('btn-quick-admin');
    const quickUserBtn = document.getElementById('btn-quick-user');
    const loginEmailField = document.getElementById('login-email');
    const loginPassField = document.getElementById('login-pass');
    const loginFormElement = document.getElementById('login-form');

    if (quickAdminBtn) {
        quickAdminBtn.addEventListener('click', () => {
            loginEmailField.value = "admin@quiloo.internal"; // Replace with your registered admin email
            loginPassField.value = "SecureAdminPass123";      // Replace with your registered admin password
            loginFormElement.dispatchEvent(new Event('submit'));
        });
    }

    if (quickUserBtn) {
        quickUserBtn.addEventListener('click', () => {
            loginEmailField.value = "user@quiloo.internal";   // Replace with your registered user email
            loginPassField.value = "SecureUserPass123";        // Replace with your registered user password
            loginFormElement.dispatchEvent(new Event('submit'));
        });
    }

    // 2. Logout Session
    btnUserLogout.addEventListener('click', async () => {
        if (confirm('Are you sure you want to log out of your session?')) {
            localStorage.setItem('loggedOut', 'true');
            if (supabase) {
                try {
                    await supabase.auth.signOut();
                } catch (err) {
                    console.warn('⚠️ Supabase client signout exception:', err);
                }
            }
            updateUIState(false);
        }
    });

    // 3. Tab Button Hook Events
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tabId = e.currentTarget.getAttribute('data-tab');
            switchTab(tabId);
        });
    });

    // 4. Tab 1 Submit Operational Sales Wizard & Shop Manager
    
    // Dynamic price populator inside wizard
    wizardShopSelect.addEventListener('change', (e) => {
        const shopId = parseInt(e.target.value);
        const shop = shopsList.find(s => s.id === shopId);
        if (shop) {
            wizardRateApplied.value = parseFloat(shop.custom_egg_rate).toFixed(2);
            calculateWizardRevenue();
        }
    });

    // Dynamic calculated revenue inside wizard
    function calculateWizardRevenue() {
        const eggs = parseInt(wizardEggsSold.value) || 0;
        const rate = parseFloat(wizardRateApplied.value) || 0;
        wizardTotalRevenue.value = (eggs * rate).toFixed(2);
        
        // If wholesale buyout is checked, match cost
        if (wizardWholesaleBuyout.checked) {
            wizardWholesaleCost.value = wizardTotalRevenue.value;
        }
    }
    wizardEggsSold.addEventListener('input', calculateWizardRevenue);
    wizardRateApplied.addEventListener('input', calculateWizardRevenue);

    // Wholesale buyout checkbox toggle
    wizardWholesaleBuyout.addEventListener('change', (e) => {
        if (e.target.checked) {
            wizardWholesaleCostContainer.classList.remove('hidden');
            calculateWizardRevenue();
        } else {
            wizardWholesaleCostContainer.classList.add('hidden');
            wizardWholesaleCost.value = "0";
        }
    });

    // Calendar month navigations
    btnCalendarPrev.addEventListener('click', () => {
        calendarCurrentDate.setMonth(calendarCurrentDate.getMonth() - 1);
        renderCalendarGrid();
        updatePnLStats();
    });
    btnCalendarNext.addEventListener('click', () => {
        calendarCurrentDate.setMonth(calendarCurrentDate.getMonth() + 1);
        renderCalendarGrid();
        updatePnLStats();
    });

    // Shop Manager Form submission
    shopManagerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = shopIdInput.value;
        const nameVal = shopName.value.trim();
        const typeVal = shopType.value;
        const rateVal = shopDefaultRate.value;
        const phoneVal = shopPhone.value.trim();

        const payload = { name: nameVal, type: typeVal, custom_egg_rate: rateVal, phone: phoneVal };

        try {
            if (id) {
                await safeFetchJson(`/api/shops/${id}`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify(payload)
                });
                alert('Shop profile updated successfully!');
            } else {
                await safeFetchJson('/api/shops', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify(payload)
                });
                alert('New customer shop registered successfully!');
            }
            cancelShopEdit();
            loadShopsList();
        } catch (err) {
            alert('Failed to save shop profile: ' + err.message);
        }
    });

    btnCancelShopEdit.addEventListener('click', cancelShopEdit);

    // Wizard Form submission (Sales + Opex)
    dailyLogWizard.addEventListener('submit', async (e) => {
        e.preventDefault();
        const dateVal = wizardDate.value;
        const shopIdVal = wizardShopSelect.value;
        const eggsVal = wizardEggsSold.value;
        const rateVal = wizardRateApplied.value;
        const revVal = wizardTotalRevenue.value;
        const buyoutVal = wizardWholesaleBuyout.checked;
        const costVal = wizardWholesaleCost.value;
        const notesVal = wizardSalesNotes.value.trim();

        const opexCat = wizardOpexCategory.value;
        const opexAmt = wizardOpexAmount.value;
        const opexDescVal = wizardOpexDesc.value.trim();

        try {
            // A. Post sales details if filled
            if (shopIdVal && eggsVal > 0) {
                await safeFetchJson('/api/daily-egg-sales', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify({
                        date: dateVal,
                        shop_id: shopIdVal,
                        eggs_sold: eggsVal,
                        rate_applied: rateVal,
                        total_revenue: revVal,
                        wholesale_buyout: buyoutVal,
                        wholesale_cost: costVal,
                        notes: notesVal
                    })
                });
            }

            // B. Post opex details if filled
            if (opexCat && opexAmt > 0) {
                await safeFetchJson('/api/daily-opex', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify({
                        date: dateVal,
                        category: opexCat,
                        amount: opexAmt,
                        description: opexDescVal
                    })
                });
            }

            dailyLogWizard.reset();
            initializeDates();
            wizardWholesaleCostContainer.classList.add('hidden');
            
            // Reload all
            await loadEggSalesList();
            await loadOpexList();
            await loadFinancialReports();
            alert('Daily operations entry logged successfully!');
        } catch (err) {
            alert('Failed to log daily operational data: ' + err.message);
        }
    });

    // 5. Tab 2 Submit Capital Expenditure Log (Maker-Checker with conditional uploads)
    const capexBillNotPresent = document.getElementById('capex-bill-not-present');
    const capexFileInput = document.getElementById('capex-file-input');
    const capexFileLabel = document.getElementById('capex-file-label');
    const capexMakerComments = document.getElementById('capex-maker-comments');
    const capexCommentsLabel = document.getElementById('capex-comments-label');

    if (capexBillNotPresent) {
        capexBillNotPresent.addEventListener('change', (e) => {
            if (e.target.checked) {
                // Bill not present: optional upload, required comments
                capexFileLabel.textContent = "Upload Bill/Invoice (Optional)";
                if (capexFileInput) capexFileInput.required = false;
                if (capexCommentsLabel) capexCommentsLabel.textContent = "Maker Comments (Required)";
                if (capexMakerComments) {
                    capexMakerComments.required = true;
                    capexMakerComments.placeholder = "Explain why the bill is missing, vendor name, etc. (Required)";
                }
            } else {
                // Bill present: required upload, optional comments
                capexFileLabel.textContent = "Upload Bill/Invoice (Required)";
                if (capexFileInput) capexFileInput.required = true;
                if (capexCommentsLabel) capexCommentsLabel.textContent = "Maker Comments (Optional)";
                if (capexMakerComments) {
                    capexMakerComments.required = false;
                    capexMakerComments.placeholder = "Provide context, vendor details, or justification...";
                }
            }
        });
    }

    const capexForm = document.getElementById('capex-form');
    capexForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const date = document.getElementById('capex-date').value;
        const amount = document.getElementById('capex-amount').value;
        const category = document.getElementById('capex-category').value;
        const bill_not_present = capexBillNotPresent ? capexBillNotPresent.checked : false;
        const maker_comments = capexMakerComments ? capexMakerComments.value.trim() : '';

        // UI validations
        if (bill_not_present && !maker_comments) {
            alert('Comments are strictly mandatory when bill/invoice is not present.');
            return;
        }

        const files = capexFileInput ? capexFileInput.files : null;
        if (!bill_not_present && (!files || files.length === 0)) {
            alert('Invoice file upload is mandatory when bill is present.');
            return;
        }

        let filename = null;
        let fileData = null;

        try {
            if (files && files.length > 0) {
                const file = files[0];
                if (file.size > 10 * 1024 * 1024) {
                    alert('File size exceeds the 10MB limit.');
                    return;
                }
                filename = file.name;
                fileData = await fileToBase64(file);
            }

            await safeFetchJson('/api/capex-ledger', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({
                    date,
                    category,
                    amount,
                    bill_not_present,
                    maker_comments,
                    filename,
                    fileData
                })
            });

            capexForm.reset();
            if (capexBillNotPresent) {
                // Reset file requirement labels
                capexFileLabel.textContent = "Upload Bill/Invoice (Required)";
                if (capexFileInput) capexFileInput.required = true;
                if (capexCommentsLabel) capexCommentsLabel.textContent = "Maker Comments (Optional)";
                if (capexMakerComments) capexMakerComments.required = false;
            }
            initializeDates();
            await loadCapexInvoices();
        } catch (err) {
            alert('Failed to log capex record: ' + err.message);
        }
    });

    // 6. Tab 4 Submit Administrative Create User Account
    const adminCreateUserForm = document.getElementById('admin-create-user-form');
    if (adminCreateUserForm) {
        adminCreateUserForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('admin-new-username').value.trim();
        const email = document.getElementById('admin-new-email').value.trim();
        const password = document.getElementById('admin-new-password').value;
        const role = document.getElementById('admin-new-role').value;

        try {
            await safeFetchJson('/api/admin/users/create', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({ email, password, role, username })
            });

            adminCreateUserForm.reset();
            alert(`Account for '${username}' registered successfully!`);
            loadAdminUsers();
        } catch (err) {
            alert('Failed to create account: ' + err.message);
        }
    });
    }

    // Save configurations
    btnSaveSettings.addEventListener('click', saveAdminConfig);

    // Recalculate
    btnRecalculate.addEventListener('click', (e) => {
        if (!currentUser || currentUser.role !== 'Admin') {
            e.preventDefault();
            alert('Recalculate ledger is available only for administrators.');
            return;
        }
        fetchAndCalculateLedger();
    });

    // Add Tab 3 transaction
    txForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentUser || currentUser.role !== 'Admin') {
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
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({ type, amount, date, notes })
            });

            txAmountInput.value = '';
            txNotesInput.value = '';

            await loadTransactions();
            await fetchAndCalculateLedger();
            txAmountInput.focus();
        } catch (err) {
            console.error('Failed to post transaction details:', err);
            alert(`Error saving transaction: ${err.message}`);
        }
    });

    // Vault file input selection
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

    btnClearSelectedFile.addEventListener('click', clearSelectedUploadFile);

    btnUploadSubmit.addEventListener('click', async () => {
        if (!selectedUploadFile) return;
        const category = docCategorySelect.value;
        await uploadDocument(selectedUploadFile, category);
        clearSelectedUploadFile();
    });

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

    docSearchInput.addEventListener('input', (e) => {
        searchPhrase = e.target.value.trim();
        filterAndRenderDocs();
    });

    document.querySelectorAll('.filter-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
            e.currentTarget.classList.add('active');
            activeFilter = e.currentTarget.getAttribute('data-filter');
            filterAndRenderDocs();
        });
    });

    // Close Modals
    if (btnPreviewClose) {
        btnPreviewClose.addEventListener('click', closePreviewModal);
    }

    window.addEventListener('click', (e) => {
        if (e.target === modalPreview) {
            closePreviewModal();
        }
    });

    // --- PWA INSTALL BANNER EVENT LISTENERS ---
    const isMobileDevice = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isStandaloneApp = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    let pwaPromptSupported = false;
    const pwaInstallHint = document.getElementById('pwa-install-hint');

    function showPwaBanner(message) {
        if (isStandaloneApp() || sessionStorage.getItem('pwa-banner-dismissed') === 'true') return;
        if (message && pwaInstallHint) {
            pwaInstallHint.textContent = message;
        }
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
        pwaPromptSupported = true;
        showPwaBanner('Install Quiloo now for the best experience.');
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
                    showPwaBanner('Tap the Share button in Safari and choose "Add to Home Screen".');
                } else {
                    showPwaBanner('Use the browser menu and choose "Add to Home screen" to install Quiloo.');
                }
            }
        });
    }

    window.addEventListener('appinstalled', () => {
        console.log('🎉 [PWA] Quiloo was successfully installed on home screen!');
        hidePwaBanner(true);
        deferredPrompt = null;
    });

    setTimeout(() => {
        if (!pwaPromptSupported && isMobileDevice && !isStandaloneApp() && sessionStorage.getItem('pwa-banner-dismissed') !== 'true') {
            showPwaBanner('If the automatic prompt is not available, use the browser menu to add Quiloo to your home screen.');
        }
    }, 2500);

    // Attach reporting refresh button event listener
    const btnRefreshReports = document.getElementById('btn-refresh-reports');
    if (btnRefreshReports) {
        btnRefreshReports.addEventListener('click', loadFinancialReports);
    }

    // --- INITIAL BOOTSTRAP ---
    async function bootstrap() {
        initializeDates();
        checkDbStatus();
        
        try {
            // Wait for Supabase to resolve the session asynchronously
            await initSupabase();
            await loadAdminConfig().catch(err => console.warn('⚠️ loadAdminConfig failed:', err));
            
            const hasSession = !!authToken && !!currentUser;
            if (hasSession && !isLoggedOut) {
                updateUIState(true);
                
                // Run core rendering loaders now that authentication is verified
                try {
                    console.log('⚡ Running core rendering loaders after session verification...');
                    await Promise.all([
                        loadTransactions().catch(err => console.warn('⚠️ loadTransactions failed:', err)),
                        loadCapexInvoices().catch(err => console.warn('⚠️ loadCapexInvoices failed:', err)),
                        fetchAndCalculateLedger().catch(err => console.warn('⚠️ fetchAndCalculateLedger failed:', err))
                    ]);
                } catch (bootLoaderErr) {
                    console.warn('⚠️ Core loaders failed:', bootLoaderErr);
                }
            } else {
                currentUser = null;
                authToken = null;
                localStorage.removeItem('authToken');
                localStorage.removeItem('adminToken');
                localStorage.removeItem('currentUser');
                updateUIState(false);
            }
        } catch (err) {
            console.warn('⚠️ initSupabase / bootstrap failed:', err);
            currentUser = null;
            authToken = null;
            localStorage.removeItem('authToken');
            localStorage.removeItem('adminToken');
            localStorage.removeItem('currentUser');
            updateUIState(false);
        }
    }

    bootstrap();
});

// Theme Persistence Management Engine
document.addEventListener("DOMContentLoaded", () => {
    const htmlRoot = document.documentElement;
    const toggleDark = document.getElementById('theme-toggle-dark');
    const toggleLight = document.getElementById('theme-toggle-light');

    function setTheme(theme) {
        if (theme === 'light') {
            htmlRoot.classList.add('light');
            sessionStorage.setItem('quiloo_theme', 'light');
            if(toggleLight) toggleLight.style.color = '#8b5cf6';
            if(toggleDark) toggleDark.style.color = '#64748b';
            updateChartTheme(true);
        } else {
            htmlRoot.classList.remove('light');
            sessionStorage.setItem('quiloo_theme', 'dark');
            if(toggleDark) toggleDark.style.color = '#8b5cf6';
            if(toggleLight) toggleLight.style.color = '#94a3b8';
            updateChartTheme(false);
        }
    }

    // Dynamic Color Inversion Function for Active Chart.js Instances
    function updateChartTheme(isLight) {
        if (typeof Chart !== 'undefined' && Chart.instances) {
            Object.values(Chart.instances).forEach(chart => {
                const textColor = isLight ? '#475569' : '#94a3b8';
                const gridColor = isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.05)';
                
                chart.options.scales.x.ticks.color = textColor;
                chart.options.scales.y.ticks.color = textColor;
                chart.options.scales.x.grid.color = gridColor;
                chart.options.scales.y.grid.color = gridColor;
                chart.update();
            });
        }
    }

    if(toggleDark) toggleDark.addEventListener('click', () => setTheme('dark'));
    if(toggleLight) toggleLight.addEventListener('click', () => setTheme('light'));

    // Enforce Default Dark Mode configuration unless active state matches memory token
    const activeSessionTheme = sessionStorage.getItem('quiloo_theme');
    setTheme(activeSessionTheme === 'light' ? 'light' : 'dark');

    // Clear theme token gracefully inside existing user-logout button listener
    const logoutBtn = document.getElementById('btn-user-logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('quiloo_theme');
        });
    }
});
