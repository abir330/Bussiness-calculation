// ==========================================================================
// TRAKER FINTECH DASHBOARD CONTROLLER (app.js)
// ==========================================================================

const API_URL = window.location.protocol === 'file:' ? 'http://localhost:8000' : '';
const EARNING_CATEGORIES = ['Sales', 'Consulting', 'Investments', 'Freelance', 'Refunds', 'Rental Income', 'Other Earning'];
const SPENDING_CATEGORIES = ['Inventory', 'Rent', 'Utilities', 'Salaries', 'Marketing', 'Software/SaaS', 'Office Supplies', 'Taxes', 'Travel', 'Insurance', 'Other Spending'];

const CHART_PALETTE = [
    '#6366f1', // Electric Indigo
    '#10b981', // Emerald
    '#3b82f6', // Blue
    '#f59e0b', // Amber
    '#ec4899', // Pink
    '#06b6d4', // Cyan
    '#f97316', // Orange
    '#14b8a6', // Teal
    '#a855f7', // Purple
    '#eab308'  // Yellow
];

// App State
let state = {
    transactions: [],
    user: null,
    token: localStorage.getItem('bizledger_token') || null,
    filters: {
        type: 'all',
        category: 'all',
        query: ''
    },
    activeChart: 'categories',
    calculator: {
        displayValue: '0',
        equation: '',
        isReset: true
    }
};

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    // Set default date to today
    const dateInput = document.getElementById('tx-date');
    if (dateInput) {
        dateInput.value = new Date().toISOString().split('T')[0];
    }

    // Initialize category datalist
    updateCategoryDatalist('earning');

    // Attach Event Listeners
    setupEventListeners();

    // Check auth status
    await checkAuth();

    // Load transactions
    await loadTransactions();
}

function setupEventListeners() {
    // Global Keyboard Shortcut: Ctrl+K / Cmd+K focus search
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            const searchInput = document.getElementById('search-input');
            if (searchInput) searchInput.focus();
        }
    });

    // Form toggle between Earning / Spending
    const toggleRadios = document.querySelectorAll('input[name="tx-type"]');
    toggleRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            updateCategoryDatalist(e.target.value);
        });
    });

    // Transaction form submission
    const txForm = document.getElementById('transaction-form');
    if (txForm) {
        txForm.addEventListener('submit', handleTransactionSubmit);
    }

    // Quick Add button scroll & focus
    const quickAddBtn = document.getElementById('quick-add-btn');
    if (quickAddBtn) {
        quickAddBtn.addEventListener('click', () => {
            const amountInput = document.getElementById('tx-amount');
            if (amountInput) {
                amountInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
                amountInput.focus();
            }
        });
    }

    // Filter changes
    document.getElementById('filter-type').addEventListener('change', (e) => {
        state.filters.type = e.target.value;
        renderDashboard();
    });

    document.getElementById('filter-category').addEventListener('change', (e) => {
        state.filters.category = e.target.value;
        renderDashboard();
    });

    document.getElementById('search-input').addEventListener('input', (e) => {
        state.filters.query = e.target.value.toLowerCase().trim();
        renderDashboard();
    });

    // Chart tabs
    const chartTabs = document.querySelectorAll('.chart-tab');
    chartTabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
            chartTabs.forEach(t => t.classList.remove('active'));
            e.target.classList.add('active');
            
            const chartType = e.target.dataset.chart;
            state.activeChart = chartType;
            
            document.querySelectorAll('.chart-container').forEach(c => c.classList.remove('active'));
            document.getElementById(`chart-${chartType}-container`).classList.add('active');
            renderCharts();
        });
    });

    // Calculator toggle (both form icon and sidebar link)
    const calcCard = document.getElementById('calculator-card');
    const calcToggleBtn = document.getElementById('calc-toggle-btn');
    const sidebarCalcBtn = document.getElementById('sidebar-calc-btn');

    const toggleCalc = () => {
        calcCard.classList.toggle('collapsed');
        if (!calcCard.classList.contains('collapsed')) {
            calcCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    if (calcToggleBtn) calcToggleBtn.addEventListener('click', toggleCalc);
    if (sidebarCalcBtn) sidebarCalcBtn.addEventListener('click', toggleCalc);

    document.getElementById('calc-close-btn').addEventListener('click', () => {
        calcCard.classList.add('collapsed');
    });

    // Calculator buttons
    const calcBtns = document.querySelectorAll('.btn-calc');
    calcBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            const val = e.target.dataset.val || e.target.parentElement.dataset.val;
            handleCalculatorInput(val);
        });
    });

    document.getElementById('calc-apply-btn').addEventListener('click', applyCalculatorResult);

    // Auth modal controls
    const authBtn = document.getElementById('auth-btn');
    const sidebarAuthLink = document.getElementById('sidebar-auth-link');
    const authModal = document.getElementById('auth-modal');
    const modalClose = document.getElementById('modal-close');

    if (authBtn) authBtn.addEventListener('click', () => showAuthModal(true));
    if (sidebarAuthLink) {
        sidebarAuthLink.addEventListener('click', (e) => {
            e.preventDefault();
            showAuthModal(true);
        });
    }
    if (modalClose) modalClose.addEventListener('click', () => showAuthModal(false));

    authModal.addEventListener('click', (e) => {
        if (e.target === authModal) showAuthModal(false);
    });

    // Auth tabs
    const toggleSignin = document.getElementById('toggle-signin');
    const toggleRegister = document.getElementById('toggle-register');
    const authForm = document.getElementById('auth-form');

    toggleSignin.addEventListener('click', () => {
        toggleSignin.classList.add('active');
        toggleRegister.classList.remove('active');
        document.getElementById('modal-title').textContent = "Sign In to Traker";
        document.getElementById('modal-subtitle').textContent = "Sync your ledger data to the cloud securely.";
        document.getElementById('auth-submit-btn').querySelector('span').textContent = "Sign In";
        clearAuthErrors();
    });

    toggleRegister.addEventListener('click', () => {
        toggleRegister.classList.add('active');
        toggleSignin.classList.remove('active');
        document.getElementById('modal-title').textContent = "Create Account";
        document.getElementById('modal-subtitle').textContent = "Register with your email to back up data.";
        document.getElementById('auth-submit-btn').querySelector('span').textContent = "Create Account";
        clearAuthErrors();
    });

    if (authForm) authForm.addEventListener('submit', handleAuthSubmit);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
}

// Helper headers
function getHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
    }
    return headers;
}

// Check Auth Status
async function checkAuth() {
    if (!state.token) {
        setAuthState(null);
        return;
    }

    try {
        const response = await fetch(`${API_URL}/api/user`, {
            method: 'GET',
            headers: getHeaders()
        });

        if (response.ok) {
            const data = await response.json();
            if (data.authenticated) {
                setAuthState(data.user);
                return;
            }
        }
    } catch (e) {
        console.error("Auth check error:", e);
    }
    
    localStorage.removeItem('bizledger_token');
    state.token = null;
    setAuthState(null);
}

function setAuthState(user) {
    state.user = user;
    const syncStatus = document.getElementById('sync-status');
    const syncText = document.getElementById('sync-text');
    const authBtn = document.getElementById('auth-btn');
    const userProfile = document.getElementById('user-profile');
    const userEmail = document.getElementById('user-email');
    
    const sidebarEmail = document.getElementById('sidebar-user-email');
    const sidebarRole = document.getElementById('sidebar-user-role');

    if (user) {
        // Logged In
        state.token = localStorage.getItem('bizledger_token');
        syncStatus.className = 'status-pill online';
        syncText.textContent = "Synced to Cloud";
        authBtn.classList.add('hidden');
        userProfile.classList.remove('hidden');
        userEmail.textContent = user.email;

        sidebarEmail.textContent = user.email;
        sidebarRole.textContent = "Cloud Account Verified";
    } else {
        // Guest Mode
        syncStatus.className = 'status-pill offline';
        syncText.textContent = "Guest Mode";
        authBtn.classList.remove('hidden');
        userProfile.classList.add('hidden');

        sidebarEmail.textContent = "Guest User";
        sidebarRole.textContent = "Offline Local Mode";
    }
}

// Load transactions list
async function loadTransactions() {
    if (state.user) {
        try {
            const response = await fetch(`${API_URL}/api/transactions`, {
                method: 'GET',
                headers: getHeaders()
            });

            if (response.ok) {
                const data = await response.json();
                state.transactions = data.transactions;
            }
        } catch (e) {
            console.error("Cloud fetch failed, fallback to local", e);
        }
    } else {
        const local = localStorage.getItem('bizledger_guest_txs');
        state.transactions = local ? JSON.parse(local) : [];
    }

    renderDashboard();
    populateCategoryFilters();
}

// Sync guest data
async function syncGuestTransactions() {
    const local = localStorage.getItem('bizledger_guest_txs');
    if (!local) return;
    
    const guestTxs = JSON.parse(local);
    if (guestTxs.length === 0) return;

    try {
        const response = await fetch(`${API_URL}/api/sync`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ transactions: guestTxs })
        });

        if (response.ok) {
            const data = await response.json();
            state.transactions = data.transactions;
            localStorage.removeItem('bizledger_guest_txs');
        }
    } catch (e) {
        console.error("Failed to sync guest transactions", e);
    }
}

// Render Dashboard
function renderDashboard() {
    calculateMetrics();
    renderLedgerTable();
    renderCharts();
}

// Calculate Summary Cards
function calculateMetrics() {
    let earningsSum = 0;
    let spendingsSum = 0;

    state.transactions.forEach(tx => {
        const amt = parseFloat(tx.amount) || 0;
        if (tx.type === 'earning') {
            earningsSum += amt;
        } else {
            spendingsSum += amt;
        }
    });

    const netBalance = earningsSum - spendingsSum;

    document.getElementById('total-balance').textContent = formatCurrency(netBalance);
    document.getElementById('total-earnings').textContent = formatCurrency(earningsSum);
    document.getElementById('total-spendings').textContent = formatCurrency(spendingsSum);

    const balElem = document.getElementById('total-balance');
    if (netBalance < 0) {
        balElem.style.color = '#f43f5e';
    } else {
        balElem.style.color = '';
    }
}

// Render Ledger Table
function renderLedgerTable() {
    const tbody = document.getElementById('ledger-rows');
    tbody.innerHTML = '';

    const filtered = state.transactions.filter(tx => {
        const matchesType = state.filters.type === 'all' || tx.type === state.filters.type;
        const matchesCategory = state.filters.category === 'all' || tx.category === state.filters.category;
        
        let matchesSearch = true;
        if (state.filters.query) {
            const desc = (tx.description || '').toLowerCase();
            const cat = tx.category.toLowerCase();
            matchesSearch = desc.includes(state.filters.query) || cat.includes(state.filters.query);
        }

        return matchesType && matchesCategory && matchesSearch;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr class="empty-state-row">
                <td colspan="6" class="text-center empty-state">
                    <i class="fa-solid fa-receipt empty-icon"></i>
                    <p>No matching transactions found.</p>
                </td>
            </tr>
        `;
        return;
    }

    filtered.forEach(tx => {
        const tr = document.createElement('tr');
        tr.className = 'tx-row';
        
        const amountClass = tx.type === 'earning' ? 'text-earning font-bold' : 'text-spending font-bold';
        const typeBadge = tx.type === 'earning' 
            ? `<span class="type-tag tag-earning"><i class="fa-solid fa-circle-arrow-up"></i> Earning</span>`
            : `<span class="type-tag tag-spending"><i class="fa-solid fa-circle-arrow-down"></i> Spending</span>`;

        tr.innerHTML = `
            <td>${formatDate(tx.date)}</td>
            <td>${typeBadge}</td>
            <td class="font-medium">${escapeHtml(tx.category)}</td>
            <td class="text-secondary">${escapeHtml(tx.description || '—')}</td>
            <td class="text-right ${amountClass}">${tx.type === 'earning' ? '+' : '-'}${formatCurrency(tx.amount)}</td>
            <td class="text-center">
                <button type="button" class="btn-delete" onclick="deleteTransaction(${tx.id})" title="Delete Transaction">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function populateCategoryFilters() {
    const catSelect = document.getElementById('filter-category');
    const selectedVal = catSelect.value;
    
    catSelect.innerHTML = '<option value="all">All Categories</option>';
    const categories = [...new Set(state.transactions.map(tx => tx.category))].sort();
    
    categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        catSelect.appendChild(option);
    });

    if (categories.includes(selectedVal)) {
        catSelect.value = selectedVal;
    } else {
        catSelect.value = 'all';
        state.filters.category = 'all';
    }
}

function updateCategoryDatalist(type) {
    const list = document.getElementById('category-options');
    if (!list) return;
    list.innerHTML = '';
    
    const categories = type === 'earning' ? EARNING_CATEGORIES : SPENDING_CATEGORIES;
    categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        list.appendChild(opt);
    });
}

// Chart Rendering
function renderCharts() {
    if (state.activeChart === 'categories') {
        renderCategoryDonutChart();
    } else {
        renderTrendsBarChart();
    }
}

function renderCategoryDonutChart() {
    const svg = document.getElementById('category-donut-chart');
    const legend = document.getElementById('category-legend');
    const centerVal = document.getElementById('donut-center-val');
    
    if (!svg || !legend) return;
    svg.innerHTML = '';
    legend.innerHTML = '';

    const selectedFormType = document.querySelector('input[name="tx-type"]:checked').value;
    const formTypeTitle = selectedFormType.charAt(0).toUpperCase() + selectedFormType.slice(1);
    document.querySelector('.donut-title').textContent = formTypeTitle;

    const dataTxs = state.transactions.filter(tx => tx.type === selectedFormType);
    
    const catGroups = {};
    let totalAmt = 0;
    
    dataTxs.forEach(tx => {
        const amt = parseFloat(tx.amount) || 0;
        catGroups[tx.category] = (catGroups[tx.category] || 0) + amt;
        totalAmt += amt;
    });

    centerVal.textContent = formatCurrency(totalAmt);

    if (totalAmt === 0) {
        svg.innerHTML = `<circle cx="100" cy="100" r="60" fill="transparent" stroke="#161f30" stroke-width="14" />`;
        legend.innerHTML = `
            <div class="legend-item" style="grid-column: 1 / span 2; text-align: center; justify-content: center; width: 100%;">
                <span>No ${selectedFormType} data yet</span>
            </div>
        `;
        return;
    }

    const categoriesSorted = Object.entries(catGroups).sort((a, b) => b[1] - a[1]);
    let cumPercentage = 0;
    const radius = 60;
    const circum = 2 * Math.PI * radius;

    categoriesSorted.forEach(([category, amt], index) => {
        const color = CHART_PALETTE[index % CHART_PALETTE.length];
        const percentage = (amt / totalAmt) * 100;
        const sliceLength = circum * (percentage / 100);
        const rotationAngle = (cumPercentage * 3.6) - 90;

        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', '100');
        circle.setAttribute('cy', '100');
        circle.setAttribute('r', radius.toString());
        circle.setAttribute('fill', 'transparent');
        circle.setAttribute('stroke', color);
        circle.setAttribute('stroke-width', '14');
        circle.setAttribute('stroke-dasharray', `${sliceLength} ${circum}`);
        circle.setAttribute('stroke-dashoffset', '0');
        circle.setAttribute('transform', `rotate(${rotationAngle} 100 100)`);
        circle.setAttribute('class', 'chart-sector');
        
        const titleTag = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        titleTag.textContent = `${category}: ${formatCurrency(amt)} (${percentage.toFixed(1)}%)`;
        circle.appendChild(titleTag);
        
        svg.appendChild(circle);
        cumPercentage += percentage;

        const legendDiv = document.createElement('div');
        legendDiv.className = 'legend-item';
        legendDiv.innerHTML = `
            <span class="legend-color" style="background-color: ${color}"></span>
            <span class="legend-text text-ellipsis" title="${category}">${category} (${percentage.toFixed(0)}%)</span>
        `;
        legend.appendChild(legendDiv);
    });
}

function renderTrendsBarChart() {
    const svg = document.getElementById('trends-bar-chart');
    if (!svg) return;
    svg.innerHTML = '';

    const dailyStats = [];
    const today = new Date();
    
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(today.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        
        let dayEarning = 0;
        let daySpending = 0;

        state.transactions.forEach(tx => {
            if (tx.date === dateStr) {
                const amt = parseFloat(tx.amount) || 0;
                if (tx.type === 'earning') dayEarning += amt;
                else daySpending += amt;
            }
        });

        const label = d.toLocaleDateString('en-US', { weekday: 'short' });
        dailyStats.push({
            date: dateStr,
            label: label,
            earning: dayEarning,
            spending: daySpending
        });
    }

    let maxVal = 50;
    dailyStats.forEach(stat => {
        if (stat.earning > maxVal) maxVal = stat.earning;
        if (stat.spending > maxVal) maxVal = stat.spending;
    });
    maxVal *= 1.15;

    const svgWidth = 350;
    const chartHeight = 150;
    const yOffset = 20;
    const xStart = 40;
    const axisWidth = svgWidth - xStart - 10;
    const colWidth = axisWidth / 7;
    const barWidth = Math.max(4, colWidth * 0.3);

    for (let i = 0; i <= 4; i++) {
        const yVal = yOffset + (chartHeight / 4) * i;
        const gridValue = maxVal - (maxVal / 4) * i;

        const gridLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        gridLine.setAttribute('x1', xStart.toString());
        gridLine.setAttribute('y1', yVal.toString());
        gridLine.setAttribute('x2', (svgWidth - 10).toString());
        gridLine.setAttribute('y2', yVal.toString());
        gridLine.setAttribute('stroke', 'rgba(255, 255, 255, 0.05)');
        gridLine.setAttribute('stroke-width', '1');
        svg.appendChild(gridLine);

        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', (xStart - 8).toString());
        labelText.setAttribute('y', (yVal + 4).toString());
        labelText.setAttribute('fill', '#64748b');
        labelText.setAttribute('font-size', '10');
        labelText.setAttribute('text-anchor', 'end');
        labelText.textContent = abbreviateNumber(gridValue);
        svg.appendChild(labelText);
    }

    dailyStats.forEach((stat, idx) => {
        const xCenter = xStart + (colWidth * idx) + (colWidth / 2);
        
        // Earning Bar
        const earnHeight = (stat.earning / maxVal) * chartHeight;
        const earnY = yOffset + chartHeight - earnHeight;
        const earnBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        earnBar.setAttribute('x', (xCenter - barWidth - 2).toString());
        earnBar.setAttribute('y', earnY.toString());
        earnBar.setAttribute('width', barWidth.toString());
        earnBar.setAttribute('height', earnHeight.toString());
        earnBar.setAttribute('fill', '#10b981');
        earnBar.setAttribute('rx', '3');
        earnBar.setAttribute('class', 'chart-sector');
        
        const earnTitle = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        earnTitle.textContent = `${stat.label} - Earned: ${formatCurrency(stat.earning)}`;
        earnBar.appendChild(earnTitle);
        svg.appendChild(earnBar);

        // Spending Bar
        const spendHeight = (stat.spending / maxVal) * chartHeight;
        const spendY = yOffset + chartHeight - spendHeight;
        const spendBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        spendBar.setAttribute('x', (xCenter + 2).toString());
        spendBar.setAttribute('y', spendY.toString());
        spendBar.setAttribute('width', barWidth.toString());
        spendBar.setAttribute('height', spendHeight.toString());
        spendBar.setAttribute('fill', '#f43f5e');
        spendBar.setAttribute('rx', '3');
        spendBar.setAttribute('class', 'chart-sector');

        const spendTitle = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        spendTitle.textContent = `${stat.label} - Spent: ${formatCurrency(stat.spending)}`;
        spendBar.appendChild(spendTitle);
        svg.appendChild(spendBar);

        // Label
        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', xCenter.toString());
        labelText.setAttribute('y', (yOffset + chartHeight + 16).toString());
        labelText.setAttribute('fill', '#94a3b8');
        labelText.setAttribute('font-size', '11');
        labelText.setAttribute('font-weight', '600');
        labelText.setAttribute('text-anchor', 'middle');
        labelText.textContent = stat.label;
        svg.appendChild(labelText);
    });
}

// Transactions Actions
async function handleTransactionSubmit(e) {
    e.preventDefault();

    const type = document.querySelector('input[name="tx-type"]:checked').value;
    const amount = parseFloat(document.getElementById('tx-amount').value);
    const date = document.getElementById('tx-date').value;
    const category = document.getElementById('tx-category').value.trim();
    const description = document.getElementById('tx-description').value.trim();

    if (!amount || !date || !category) return;
    const txPayload = { amount, type, category, description, date };

    if (state.user) {
        try {
            const response = await fetch(`${API_URL}/api/transactions`, {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify(txPayload)
            });

            if (response.ok) {
                const data = await response.json();
                state.transactions.unshift(data.transaction);
            } else {
                alert("Failed to save transaction to server.");
            }
        } catch (err) {
            console.error("Cloud post error", err);
            alert("Error connecting to server.");
            return;
        }
    } else {
        const localTx = { id: Date.now(), ...txPayload };
        state.transactions.unshift(localTx);
        localStorage.setItem('bizledger_guest_txs', JSON.stringify(state.transactions));
    }

    document.getElementById('tx-amount').value = '';
    document.getElementById('tx-category').value = '';
    document.getElementById('tx-description').value = '';

    renderDashboard();
    populateCategoryFilters();
}

async function deleteTransaction(id) {
    if (confirm("Are you sure you want to delete this transaction?")) {
        if (state.user) {
            try {
                const response = await fetch(`${API_URL}/api/transactions/${id}`, {
                    method: 'DELETE',
                    headers: getHeaders()
                });

                if (response.ok) {
                    state.transactions = state.transactions.filter(tx => tx.id !== id);
                }
            } catch (err) {
                console.error("Delete error", err);
            }
        } else {
            state.transactions = state.transactions.filter(tx => tx.id !== id);
            localStorage.setItem('bizledger_guest_txs', JSON.stringify(state.transactions));
        }

        renderDashboard();
        populateCategoryFilters();
    }
}
window.deleteTransaction = deleteTransaction;

// Calculator Widget Logic
function handleCalculatorInput(val) {
    if (!val) return;
    
    const display = document.getElementById('calc-display');
    const history = document.getElementById('calc-history');

    if (val === 'C') {
        state.calculator.displayValue = '0';
        state.calculator.equation = '';
        state.calculator.isReset = true;
    } else if (val === '=') {
        const eq = state.calculator.equation;
        if (!eq) return;

        const safeRegex = /^[0-9+\-*/().\s]*$/;
        if (!safeRegex.test(eq)) {
            display.textContent = 'Error';
            state.calculator.equation = '';
            state.calculator.isReset = true;
            return;
        }

        try {
            const result = new Function(`return (${eq})`)();
            const formattedResult = parseFloat(result.toFixed(4));
            
            history.textContent = eq + ' =';
            display.textContent = formattedResult.toString();
            state.calculator.displayValue = formattedResult.toString();
            state.calculator.equation = formattedResult.toString();
            state.calculator.isReset = true;
        } catch (e) {
            display.textContent = 'Error';
            state.calculator.equation = '';
            state.calculator.isReset = true;
        }
    } else {
        if (state.calculator.isReset && !['+', '-', '*', '/'].includes(val)) {
            state.calculator.equation = val;
            state.calculator.isReset = false;
        } else {
            state.calculator.equation += val;
            state.calculator.isReset = false;
        }
        
        display.textContent = state.calculator.equation;
        history.textContent = '';
    }
}

function applyCalculatorResult() {
    const val = parseFloat(state.calculator.displayValue);
    if (!isNaN(val) && val > 0) {
        document.getElementById('tx-amount').value = val.toFixed(2);
        document.getElementById('calculator-card').classList.add('collapsed');
    }
}

// Auth Dialog Logic
function showAuthModal(show) {
    const modal = document.getElementById('auth-modal');
    if (show) {
        modal.classList.remove('hidden');
        clearAuthErrors();
    } else {
        modal.classList.add('hidden');
    }
}

function clearAuthErrors() {
    const banner = document.getElementById('auth-error');
    if (banner) banner.classList.add('hidden');
}

function showAuthError(msg) {
    const banner = document.getElementById('auth-error');
    const msgSpan = document.getElementById('auth-error-msg');
    if (msgSpan) msgSpan.textContent = msg;
    if (banner) banner.classList.remove('hidden');
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    clearAuthErrors();

    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const isRegister = document.getElementById('toggle-register').classList.contains('active');

    const endpoint = isRegister ? '/api/register' : '/api/login';

    try {
        const response = await fetch(`${API_URL}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();

        if (response.ok) {
            localStorage.setItem('bizledger_token', data.token);
            state.token = data.token;
            setAuthState(data.user);

            await syncGuestTransactions();
            await loadTransactions();
            showAuthModal(false);
            
            document.getElementById('auth-email').value = '';
            document.getElementById('auth-password').value = '';
        } else {
            showAuthError(data.error || "Authentication failed.");
        }
    } catch (err) {
        console.error("Auth fetch failed:", err);
        showAuthError("Server is offline or unreachable.");
    }
}

async function handleLogout() {
    if (confirm("Are you sure you want to sign out?")) {
        try {
            await fetch(`${API_URL}/api/logout`, {
                method: 'POST',
                headers: getHeaders()
            });
        } catch (e) {}

        localStorage.removeItem('bizledger_token');
        state.token = null;
        setAuthState(null);
        await loadTransactions();
    }
}

// Helpers
function formatCurrency(val) {
    const num = parseFloat(val);
    if (isNaN(num)) return '$0.00';
    return '$' + num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
}

function abbreviateNumber(value) {
    const num = Math.abs(value);
    if (num >= 1e6) return (value / 1e6).toFixed(1) + 'M';
    if (num >= 1e3) return (value / 1e3).toFixed(1) + 'K';
    return Math.round(value).toString();
}

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
