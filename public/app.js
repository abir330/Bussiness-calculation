// ==========================================================================
// BIZLEDGER FRONTEND CONTROLLER (app.js)
// ==========================================================================

// Constants
const API_URL = window.location.protocol === 'file:' ? 'http://localhost:8000' : '';
const EARNING_CATEGORIES = ['Sales', 'Consulting', 'Investments', 'Freelance', 'Refunds', 'Rental Income', 'Other Earning'];
const SPENDING_CATEGORIES = ['Inventory', 'Rent', 'Utilities', 'Salaries', 'Marketing', 'Software/SaaS', 'Office Supplies', 'Taxes', 'Travel', 'Insurance', 'Other Spending'];

const CHART_PALETTE = [
    '#8b5cf6', // Violet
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

// ==========================================================================
// INITIALIZATION & EVENT REGISTER
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    // Set default date to today
    const dateInput = document.getElementById('tx-date');
    if (dateInput) {
        dateInput.value = new Date().toISOString().split('T')[0];
    }

    // Initialize category datalist suggestions
    updateCategoryDatalist('earning');

    // Attach Event Listeners
    setupEventListeners();

    // Check auth status
    await checkAuth();

    // Load transactions and render
    await loadTransactions();
}

function setupEventListeners() {
    // Form toggle between Earning / Spending
    const toggleRadios = document.querySelectorAll('input[name="tx-type"]');
    toggleRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            updateCategoryDatalist(e.target.value);
        });
    });

    // Transaction form submission
    const txForm = document.getElementById('transaction-form');
    txForm.addEventListener('submit', handleTransactionSubmit);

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

    // Chart toggle tabs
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

    // Calculator toggle
    const calcCard = document.getElementById('calculator-card');
    document.getElementById('calc-toggle-btn').addEventListener('click', () => {
        calcCard.classList.toggle('collapsed');
    });

    document.getElementById('calc-close-btn').addEventListener('click', () => {
        calcCard.classList.add('collapsed');
    });

    // Calculator buttons
    const calcBtns = document.querySelectorAll('.btn-calc');
    calcBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            handleCalculatorInput(e.target.dataset.val);
        });
    });

    // Calculator Apply Result
    document.getElementById('calc-apply-btn').addEventListener('click', applyCalculatorResult);

    // Auth modal open/close
    const authBtn = document.getElementById('auth-btn');
    const authModal = document.getElementById('auth-modal');
    const modalClose = document.getElementById('modal-close');

    authBtn.addEventListener('click', () => {
        showAuthModal(true);
    });

    modalClose.addEventListener('click', () => {
        showAuthModal(false);
    });

    // Close modal clicking outside card
    authModal.addEventListener('click', (e) => {
        if (e.target === authModal) {
            showAuthModal(false);
        }
    });

    // Auth modal tab toggles
    const toggleSignin = document.getElementById('toggle-signin');
    const toggleRegister = document.getElementById('toggle-register');
    const authForm = document.getElementById('auth-form');

    toggleSignin.addEventListener('click', () => {
        toggleSignin.classList.add('active');
        toggleRegister.classList.remove('active');
        document.getElementById('modal-title').textContent = "Sign In to BizLedger";
        document.getElementById('modal-subtitle').textContent = "Sync your ledger data to the cloud securely.";
        document.getElementById('auth-submit-btn').querySelector('span').textContent = "Sign In";
        document.getElementById('auth-submit-btn').querySelector('i').className = "fa-solid fa-arrow-right-to-bracket";
        clearAuthErrors();
    });

    toggleRegister.addEventListener('click', () => {
        toggleRegister.classList.add('active');
        toggleSignin.classList.remove('active');
        document.getElementById('modal-title').textContent = "Create Account";
        document.getElementById('modal-subtitle').textContent = "Register with your email to back up data.";
        document.getElementById('auth-submit-btn').querySelector('span').textContent = "Create Account";
        document.getElementById('auth-submit-btn').querySelector('i').className = "fa-solid fa-user-plus";
        clearAuthErrors();
    });

    // Auth form submit
    authForm.addEventListener('submit', handleAuthSubmit);

    // Logout button
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
}

// ==========================================================================
// CORE API & DATA UTILITIES
// ==========================================================================

// Helper headers
function getHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
    }
    return headers;
}

// Verify authorization token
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
        console.error("Auth check failed:", e);
    }
    
    // Invalid/expired token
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

    if (user) {
        // Logged In
        state.token = localStorage.getItem('bizledger_token');
        syncStatus.className = 'status-pill online';
        syncText.textContent = "Synced to Cloud";
        authBtn.classList.add('hidden');
        userProfile.classList.remove('hidden');
        userEmail.textContent = user.email;
    } else {
        // Offline / Guest Mode
        syncStatus.className = 'status-pill offline';
        syncText.textContent = "Guest Mode (Local)";
        authBtn.classList.remove('hidden');
        userProfile.classList.add('hidden');
    }
}

// Load transactions list (from API or LocalStorage)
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
            } else {
                console.error("Failed to load cloud transactions");
            }
        } catch (e) {
            console.error("Cloud connection failed. Falling back to local copy.", e);
        }
    } else {
        // Load Guest Transactions
        const local = localStorage.getItem('bizledger_guest_txs');
        state.transactions = local ? JSON.parse(local) : [];
    }

    // Refresh display
    renderDashboard();
    populateCategoryFilters();
}

// Sync guest transactions to database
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
            // Server returns merged list
            state.transactions = data.transactions;
            // Clear guest records
            localStorage.removeItem('bizledger_guest_txs');
            console.log("Offline records merged successfully!");
        }
    } catch (e) {
        console.error("Failed to sync guest transactions to cloud:", e);
    }
}

// ==========================================================================
// RENDER CONTROLLER
// ==========================================================================

function renderDashboard() {
    calculateMetrics();
    renderLedgerTable();
    renderCharts();
}

// Recalculate summary metrics cards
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

    // Apply color class to balance
    const balCard = document.querySelector('.card-balance');
    if (netBalance < 0) {
        balCard.style.color = '#f43f5e';
    } else {
        balCard.style.color = '';
    }
}

// Render ledger history table
function renderLedgerTable() {
    const tbody = document.getElementById('ledger-rows');
    tbody.innerHTML = '';

    // Filter transactions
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

// Populate Category Filter selection options
function populateCategoryFilters() {
    const catSelect = document.getElementById('filter-category');
    const selectedVal = catSelect.value;
    
    catSelect.innerHTML = '<option value="all">All Categories</option>';
    
    // Find all unique categories currently used
    const categories = [...new Set(state.transactions.map(tx => tx.category))].sort();
    
    categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        catSelect.appendChild(option);
    });

    // Re-select previous value if still exists
    if (categories.includes(selectedVal)) {
        catSelect.value = selectedVal;
    } else {
        catSelect.value = 'all';
        state.filters.category = 'all';
    }
}

// Dynamic dropdown recommendations for form input
function updateCategoryDatalist(type) {
    const list = document.getElementById('category-options');
    list.innerHTML = '';
    
    const categories = type === 'earning' ? EARNING_CATEGORIES : SPENDING_CATEGORIES;
    categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        list.appendChild(opt);
    });
}

// ==========================================================================
// CHART GENERATORS (DYNAMIC SVG)
// ==========================================================================

function renderCharts() {
    if (state.activeChart === 'categories') {
        renderCategoryDonutChart();
    } else {
        renderTrendsBarChart();
    }
}

// Render Donut Chart for Categories
function renderCategoryDonutChart() {
    const svg = document.getElementById('category-donut-chart');
    const legend = document.getElementById('category-legend');
    const centerVal = document.getElementById('donut-center-val');
    
    svg.innerHTML = '';
    legend.innerHTML = '';

    // Calculate category values for active type (or all if filtered)
    // We will base the category donut on the type selected in transaction-form toggle for high relevance
    const selectedFormType = document.querySelector('input[name="tx-type"]:checked').value;
    const formTypeTitle = selectedFormType.charAt(0).toUpperCase() + selectedFormType.slice(1);
    document.querySelector('.donut-title').textContent = formTypeTitle;

    const dataTxs = state.transactions.filter(tx => tx.type === selectedFormType);
    
    // Group transactions by category
    const catGroups = {};
    let totalAmt = 0;
    
    dataTxs.forEach(tx => {
        const amt = parseFloat(tx.amount) || 0;
        catGroups[tx.category] = (catGroups[tx.category] || 0) + amt;
        totalAmt += amt;
    });

    centerVal.textContent = formatCurrency(totalAmt);

    if (totalAmt === 0) {
        // Render dummy circle for empty data
        svg.innerHTML = `
            <circle cx="100" cy="100" r="60" fill="transparent" stroke="#1e293b" stroke-width="12" />
        `;
        legend.innerHTML = `
            <div class="legend-item" style="grid-column: 1 / span 2; text-align: center; justify-content: center; width: 100%;">
                <span>No ${selectedFormType} transactions found.</span>
            </div>
        `;
        return;
    }

    const categoriesSorted = Object.entries(catGroups).sort((a, b) => b[1] - a[1]);
    
    let cumPercentage = 0;
    const radius = 60;
    const circum = 2 * Math.PI * radius; // ~377

    categoriesSorted.forEach(([category, amt], index) => {
        const color = CHART_PALETTE[index % CHART_PALETTE.length];
        const percentage = (amt / totalAmt) * 100;
        
        // Donut circle slice length
        const sliceLength = circum * (percentage / 100);
        const rotationAngle = (cumPercentage * 3.6) - 90; // Rotate starting point, subtract 90deg to start at 12 o'clock

        // Add SVG circle path
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', '100');
        circle.setAttribute('cy', '100');
        circle.setAttribute('r', radius.toString());
        circle.setAttribute('fill', 'transparent');
        circle.setAttribute('stroke', color);
        circle.setAttribute('stroke-width', '12');
        circle.setAttribute('stroke-dasharray', `${sliceLength} ${circum}`);
        circle.setAttribute('stroke-dashoffset', '0');
        circle.setAttribute('transform', `rotate(${rotationAngle} 100 100)`);
        circle.setAttribute('class', 'chart-sector');
        
        // Tooltip description
        const titleTag = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        titleTag.textContent = `${category}: ${formatCurrency(amt)} (${percentage.toFixed(1)}%)`;
        circle.appendChild(titleTag);
        
        svg.appendChild(circle);

        cumPercentage += percentage;

        // Add legend element
        const legendDiv = document.createElement('div');
        legendDiv.className = 'legend-item';
        legendDiv.innerHTML = `
            <span class="legend-color" style="background-color: ${color}"></span>
            <span class="legend-text text-ellipsis" title="${category}">${category} (${percentage.toFixed(0)}%)</span>
        `;
        legend.appendChild(legendDiv);
    });
}

// Render Weekly Earnings vs Spendings comparative Bar Chart
function renderTrendsBarChart() {
    const svg = document.getElementById('trends-bar-chart');
    svg.innerHTML = '';

    // Calculate details for the last 7 calendar days
    const dailyStats = [];
    const today = new Date();
    
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(today.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        
        // Sum earnings & spendings for this date
        let dayEarning = 0;
        let daySpending = 0;

        state.transactions.forEach(tx => {
            if (tx.date === dateStr) {
                const amt = parseFloat(tx.amount) || 0;
                if (tx.type === 'earning') {
                    dayEarning += amt;
                } else {
                    daySpending += amt;
                }
            }
        });

        // Label formatting: e.g. "Mon"
        const label = d.toLocaleDateString('en-US', { weekday: 'short' });
        dailyStats.push({
            date: dateStr,
            label: label,
            earning: dayEarning,
            spending: daySpending
        });
    }

    // Find max value to scale chart
    let maxVal = 50; // Minimum scaling standard
    dailyStats.forEach(stat => {
        if (stat.earning > maxVal) maxVal = stat.earning;
        if (stat.spending > maxVal) maxVal = stat.spending;
    });

    // Add extra padding to maxVal
    maxVal = maxVal * 1.15;

    // SVG parameters
    const svgWidth = 350;
    const svgHeight = 200;
    const chartHeight = 150;
    const yOffset = 20; // Top padding
    const xStart = 40; // Left padding for Y Axis
    const axisWidth = svgWidth - xStart - 10;
    const colWidth = axisWidth / 7;
    const barWidth = Math.max(4, colWidth * 0.3);

    // Draw grid lines
    const gridCount = 4;
    for (let i = 0; i <= gridCount; i++) {
        const yVal = yOffset + (chartHeight / gridCount) * i;
        const gridValue = maxVal - (maxVal / gridCount) * i;

        // Draw horizontal line
        const gridLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        gridLine.setAttribute('x1', xStart.toString());
        gridLine.setAttribute('y1', yVal.toString());
        gridLine.setAttribute('x2', (svgWidth - 10).toString());
        gridLine.setAttribute('y2', yVal.toString());
        gridLine.setAttribute('stroke', 'rgba(255, 255, 255, 0.05)');
        gridLine.setAttribute('stroke-width', '1');
        svg.appendChild(gridLine);

        // Draw Y Axis Labels
        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', (xStart - 8).toString());
        labelText.setAttribute('y', (yVal + 4).toString());
        labelText.setAttribute('fill', '#64748b');
        labelText.setAttribute('font-size', '10');
        labelText.setAttribute('text-anchor', 'end');
        labelText.textContent = abbreviateNumber(gridValue);
        svg.appendChild(labelText);
    }

    // Render bars for each day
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
        earnBar.setAttribute('rx', '2');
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
        spendBar.setAttribute('rx', '2');
        spendBar.setAttribute('class', 'chart-sector');

        const spendTitle = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        spendTitle.textContent = `${stat.label} - Spent: ${formatCurrency(stat.spending)}`;
        spendBar.appendChild(spendTitle);
        svg.appendChild(spendBar);

        // Render X Axis Day Labels
        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', xCenter.toString());
        labelText.setAttribute('y', (yOffset + chartHeight + 16).toString());
        labelText.setAttribute('fill', '#94a3b8');
        labelText.setAttribute('font-size', '11');
        labelText.setAttribute('font-weight', '500');
        labelText.setAttribute('text-anchor', 'middle');
        labelText.textContent = stat.label;
        svg.appendChild(labelText);
    });
}

// ==========================================================================
// ACTIONS (ADD / DELETE)
// ==========================================================================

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
        // Sync with Python backend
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
                alert("Failed to save transaction to cloud database.");
            }
        } catch (err) {
            console.error("Cloud error, saving locally temporarily", err);
            alert("Error connecting to server. Transaction was not saved.");
            return;
        }
    } else {
        // Guest mode Local Saving
        const localTx = {
            id: Date.now(), // Unique local ID
            ...txPayload
        };
        state.transactions.unshift(localTx);
        localStorage.setItem('bizledger_guest_txs', JSON.stringify(state.transactions));
    }

    // Reset Form (keep date same for convenience, reset calculator state)
    document.getElementById('tx-amount').value = '';
    document.getElementById('tx-category').value = '';
    document.getElementById('tx-description').value = '';
    state.calculator.displayValue = '0';
    state.calculator.equation = '';
    document.getElementById('calc-display').textContent = '0';
    document.getElementById('calc-history').textContent = '';

    // Re-render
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
                } else {
                    alert("Failed to delete transaction from database.");
                }
            } catch (err) {
                console.error("Network error deleting", err);
                alert("Error connecting to server.");
            }
        } else {
            // Local deletion
            state.transactions = state.transactions.filter(tx => tx.id !== id);
            localStorage.setItem('bizledger_guest_txs', JSON.stringify(state.transactions));
        }

        renderDashboard();
        populateCategoryFilters();
    }
}

// Make delete function globally accessible (called via onclick attribute in HTML)
window.deleteTransaction = deleteTransaction;

// ==========================================================================
// ARITHMETIC CALCULATOR CONTROLLER
// ==========================================================================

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

        // Perform safe evaluation by strictly validating character alphabet
        const safeRegex = /^[0-9+\-*/().\s]*$/;
        if (!safeRegex.test(eq)) {
            display.textContent = 'Error';
            state.calculator.equation = '';
            state.calculator.isReset = true;
            return;
        }

        try {
            // Safe evaluation using Function context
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
        // Appending input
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
        // Collapse card
        document.getElementById('calculator-card').classList.add('collapsed');
    }
}

// ==========================================================================
// AUTHENTICATION SYSTEM (MODAL CONTROLLER)
// ==========================================================================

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
    banner.classList.add('hidden');
}

function showAuthError(msg) {
    const banner = document.getElementById('auth-error');
    const msgSpan = document.getElementById('auth-error-msg');
    msgSpan.textContent = msg;
    banner.classList.remove('hidden');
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
            // Save Token
            localStorage.setItem('bizledger_token', data.token);
            state.token = data.token;
            setAuthState(data.user);

            // Sync guest transactions
            await syncGuestTransactions();

            // Load all user database transactions
            await loadTransactions();

            // Close modal
            showAuthModal(false);
            
            // Reset input values
            document.getElementById('auth-email').value = '';
            document.getElementById('auth-password').value = '';
        } else {
            showAuthError(data.error || "Authentication failed. Please check credentials.");
        }
    } catch (err) {
        console.error("Auth server connection failed:", err);
        showAuthError("Server is offline or unreachable. Please try again later.");
    }
}

async function handleLogout() {
    if (confirm("Are you sure you want to sign out?")) {
        try {
            await fetch(`${API_URL}/api/logout`, {
                method: 'POST',
                headers: getHeaders()
            });
        } catch (e) {
            console.error("Logout request error", e);
        }

        // Clean client state
        localStorage.removeItem('bizledger_token');
        state.token = null;
        setAuthState(null);

        // Load empty guest state
        await loadTransactions();
    }
}

// ==========================================================================
// STRING & NUMBER FORMATTING HELPERS
// ==========================================================================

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
    if (num >= 1e6) {
        return (value / 1e6).toFixed(1) + 'M';
    } else if (num >= 1e3) {
        return (value / 1e3).toFixed(1) + 'K';
    }
    return Math.round(value).toString();
}

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
