# Sales Analytics Dashboard Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single-page HTML sales analytics dashboard from two CSVs (999 customers, 3,000 transactions, Mar 2021–Mar 2023) and deploy it as a static site on Vercel.

**Architecture:** A Node.js build script (`scripts/build-data.js`) reads both CSVs, computes all aggregations, and embeds the results as an inline `const DASH_DATA = {...}` block inside `dashboard.html`. The dashboard is a fully self-contained HTML file — Chart.js v4.4.4 is loaded from CDN, all data is pre-computed, and a year filter tab switches between pre-computed datasets client-side with no server round-trips.

**Tech Stack:** Node.js (built-ins only: `fs`, `path`), HTML/CSS, vanilla JS, Chart.js v4.4.4 (jsDelivr CDN), Vercel static hosting.

---

## File Map

| File | Role |
|------|------|
| `scripts/build-data.js` | Reads CSVs → computes DASH_DATA → rewrites `<!-- DATA_PLACEHOLDER -->` block in `dashboard.html` |
| `dashboard.html` | Complete self-contained dashboard — HTML structure, CSS, Chart.js setup, year-filter JS, all charts |
| `index.html` | **Unchanged** — existing Claude comparison page |

CSV source paths (passed as arguments or hardcoded for initial run):
- `customers.csv` path: user's Downloads folder (passed via CLI arg)
- `transactions.csv` path: user's Downloads folder (passed via CLI arg)

---

## Chunk 1: Build Script + Dashboard Scaffold

### Task 1: Create the data build script

**Files:**
- Create: `scripts/build-data.js`

- [ ] **Step 1.1: Create `scripts/build-data.js` with CSV parser and all aggregations**

```js
// scripts/build-data.js
// Usage: node scripts/build-data.js <path/to/customers.csv> <path/to/transactions.csv>
// Reads both CSVs, computes DASH_DATA, rewrites DATA_PLACEHOLDER in dashboard.html

const fs   = require('fs');
const path = require('path');

// ── CSV parser (no quoted-comma fields in this dataset) ─────────────────────
function parseCSV(filepath) {
  const raw     = fs.readFileSync(filepath, 'utf8');
  const lines   = raw.replace(/\r/g, '').trim().split('\n');
  const headers = lines[0].split(',').map(h => h.trim());
  return lines.slice(1).map(line => {
    const vals = line.split(',');
    const obj  = {};
    headers.forEach((h, i) => { obj[h] = (vals[i] || '').trim(); });
    return obj;
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun',
                     'Jul','Aug','Sep','Oct','Nov','Dec'];

function rev(tx) {
  return parseFloat(tx.Price) - parseFloat(tx.Discounts);   // Price - Discounts
}

function getYear(dateStr)  { return dateStr.split('-')[2]; }            // DD-MM-YYYY
function getMonth(dateStr) { return parseInt(dateStr.split('-')[1]); }  // 1-based

function monthLabel(dateStr) {
  const [, mm, yyyy] = dateStr.split('-');
  return MONTH_NAMES[parseInt(mm) - 1] + "'" + yyyy.slice(2);  // e.g. "Mar'21"
}

function fmtDate(date) {
  return date.toISOString().slice(0, 10);
}

// ── Main ─────────────────────────────────────────────────────────────────────
const [,, custPath, txPath] = process.argv;
if (!custPath || !txPath) {
  console.error('Usage: node scripts/build-data.js <customers.csv> <transactions.csv>');
  process.exit(1);
}

const customers    = parseCSV(custPath);
const transactions = parseCSV(txPath);

// Build customer lookup: Customer_ID → { Location, Age, Gender }
const custMap = {};
customers.forEach(c => {
  custMap[c.Customer_ID] = { location: c.Location, age: parseInt(c.Age), gender: c.Gender };
});

// ── KPIs per year ─────────────────────────────────────────────────────────────
const YEARS = ['2021', '2022', '2023', 'all'];
const kpiAcc = {};
YEARS.forEach(y => { kpiAcc[y] = { revenue: 0, transactions: 0, custSet: new Set(), returned: 0 }; });

transactions.forEach(tx => {
  const y   = getYear(tx.Date_of_Purchase);
  const r   = rev(tx);
  const ret = tx.Returned === 'TRUE';

  [y, 'all'].forEach(key => {
    if (!kpiAcc[key]) return;
    kpiAcc[key].revenue       += r;
    kpiAcc[key].transactions  += 1;
    kpiAcc[key].custSet.add(tx.Customer_ID);
    if (ret) kpiAcc[key].returned += 1;
  });
});

const kpis = {};
YEARS.forEach(y => {
  const a = kpiAcc[y];
  kpis[y] = {
    revenue:     Math.round(a.revenue * 100) / 100,
    transactions: a.transactions,
    customers:   a.custSet.size,
    returnRate:  a.transactions > 0 ? Math.round((a.returned / a.transactions) * 10000) / 100 : 0
  };
});

// ── Monthly revenue ───────────────────────────────────────────────────────────
// Build ordered month sequence for "all": Mar'21 → Mar'23 (25 months)
function buildMonthSequence(startMM, startYYYY, endMM, endYYYY) {
  const seq = [];
  let mm = startMM, yyyy = startYYYY;
  while (yyyy < endYYYY || (yyyy === endYYYY && mm <= endMM)) {
    seq.push({ label: MONTH_NAMES[mm-1] + "'" + String(yyyy).slice(2), mm, yyyy, revenue: 0 });
    mm++;
    if (mm > 12) { mm = 1; yyyy++; }
  }
  return seq;
}

const monthSeqAll  = buildMonthSequence(3, 2021, 3, 2023);  // 25 entries
const monthSeq2021 = buildMonthSequence(3, 2021, 12, 2021); // 10 entries
const monthSeq2022 = buildMonthSequence(1, 2022, 12, 2022); // 12 entries
const monthSeq2023 = buildMonthSequence(1, 2023, 3, 2023);  // 3 entries

transactions.forEach(tx => {
  const y  = parseInt(getYear(tx.Date_of_Purchase));
  const mm = getMonth(tx.Date_of_Purchase);
  const r  = rev(tx);

  // find slot in each sequence
  [monthSeqAll, monthSeq2021, monthSeq2022, monthSeq2023].forEach(seq => {
    const slot = seq.find(s => s.yyyy === y && s.mm === mm);
    if (slot) slot.revenue += r;
  });
});

function seqToData(seq) {
  return seq.map(s => ({ label: s.label, revenue: Math.round(s.revenue * 100) / 100 }));
}

const monthlyRevenue = {
  '2021': seqToData(monthSeq2021),
  '2022': seqToData(monthSeq2022),
  '2023': seqToData(monthSeq2023),
  'all':  seqToData(monthSeqAll)
};

// ── Category revenue (all-time) ────────────────────────────────────────────
const catAcc = {};
transactions.forEach(tx => {
  const c = tx.Product_Category;
  catAcc[c] = (catAcc[c] || 0) + rev(tx);
});
const categoryRevenue = Object.entries(catAcc)
  .map(([name, revenue]) => ({ name, revenue: Math.round(revenue * 100) / 100 }))
  .sort((a, b) => b.revenue - a.revenue);

// ── City revenue (all-time, top 5) ────────────────────────────────────────
const cityAcc = {};
transactions.forEach(tx => {
  const cust = custMap[tx.Customer_ID];
  if (!cust) return;
  const city = cust.location;
  cityAcc[city] = (cityAcc[city] || 0) + rev(tx);
});
const cityRevenue = Object.entries(cityAcc)
  .map(([city, revenue]) => ({ city, revenue: Math.round(revenue * 100) / 100 }))
  .sort((a, b) => b.revenue - a.revenue)
  .slice(0, 5);

// ── Gender breakdown (from customers.csv) ─────────────────────────────────
const genderAcc = {};
customers.forEach(c => {
  genderAcc[c.Gender] = (genderAcc[c.Gender] || 0) + 1;
});
const genderBreakdown = Object.entries(genderAcc)
  .map(([gender, count]) => ({ gender, count }))
  .sort((a, b) => b.count - a.count);

// ── Age distribution (from customers.csv) ─────────────────────────────────
const AGE_BUCKETS = [
  { bucket: '18–24', min: 18, max: 24 },
  { bucket: '25–34', min: 25, max: 34 },
  { bucket: '35–44', min: 35, max: 44 },
  { bucket: '45–54', min: 45, max: 54 },
  { bucket: '55–64', min: 55, max: 64 },
];
const ageCounts = Object.fromEntries(AGE_BUCKETS.map(b => [b.bucket, 0]));
let ageOther = 0;

customers.forEach(c => {
  const age = parseInt(c.Age);
  if (isNaN(age)) return;
  const bucket = AGE_BUCKETS.find(b => age >= b.min && age <= b.max);
  if (bucket) ageCounts[bucket.bucket]++;
  else ageOther++;
});

const ageDistribution = AGE_BUCKETS.map(b => ({ bucket: b.bucket, count: ageCounts[b.bucket] }));
if (ageOther > 0) ageDistribution.push({ bucket: 'Other', count: ageOther });

// ── Channel breakdown (all-time) ─────────────────────────────────────────
const chanAcc = {};
transactions.forEach(tx => { chanAcc[tx.Purchase_Channel] = (chanAcc[tx.Purchase_Channel] || 0) + 1; });
const channelBreakdown = Object.entries(chanAcc)
  .map(([channel, count]) => ({ channel, count }))
  .sort((a, b) => b.count - a.count);

// ── Payment methods (all-time) ────────────────────────────────────────────
const payAcc = {};
transactions.forEach(tx => { payAcc[tx.Mode_of_Payment] = (payAcc[tx.Mode_of_Payment] || 0) + 1; });
const paymentMethods = Object.entries(payAcc)
  .map(([method, count]) => ({ method, count }))
  .sort((a, b) => b.count - a.count);

// ── Return rate by category (all-time) ───────────────────────────────────
const retAcc = {};
transactions.forEach(tx => {
  const c = tx.Product_Category;
  if (!retAcc[c]) retAcc[c] = { total: 0, returned: 0 };
  retAcc[c].total++;
  if (tx.Returned === 'TRUE') retAcc[c].returned++;
});
const returnRateByCategory = Object.entries(retAcc)
  .map(([name, { total, returned }]) => ({
    name,
    rate: Math.round((returned / total) * 10000) / 10000  // 0–1 float, 4 decimal places
  }))
  .sort((a, b) => b.rate - a.rate);

// ── Assemble DASH_DATA ────────────────────────────────────────────────────
const DASH_DATA = {
  meta: {
    generatedAt:       fmtDate(new Date()),
    totalCustomers:    customers.length,
    totalTransactions: transactions.length,
    dateRange:         'Mar 2021 – Mar 2023'
  },
  kpis,
  monthlyRevenue,
  categoryRevenue,
  cityRevenue,
  genderBreakdown,
  ageDistribution,
  channelBreakdown,
  paymentMethods,
  returnRateByCategory
};

// ── Embed into dashboard.html ─────────────────────────────────────────────
const dashPath = path.join(__dirname, '..', 'dashboard.html');
let html = fs.readFileSync(dashPath, 'utf8');

const block = `<!-- DATA_PLACEHOLDER -->
<script>
  // ⚠️ Auto-generated by scripts/build-data.js — do not edit manually
  const DASH_DATA = ${JSON.stringify(DASH_DATA, null, 2)};
</script>
<!-- /DATA_PLACEHOLDER -->`;

const RE = /<!-- DATA_PLACEHOLDER -->[\s\S]*?<!-- \/DATA_PLACEHOLDER -->/;
if (!RE.test(html)) {
  console.error('ERROR: DATA_PLACEHOLDER sentinel not found in dashboard.html');
  process.exit(1);
}

html = html.replace(RE, block);
fs.writeFileSync(dashPath, html, 'utf8');
console.log('✅ dashboard.html updated with DASH_DATA');
console.log(`   Customers: ${DASH_DATA.meta.totalCustomers}`);
console.log(`   Transactions: ${DASH_DATA.meta.totalTransactions}`);
console.log(`   All-time revenue: ₹${DASH_DATA.kpis.all.revenue.toLocaleString()}`);
console.log(`   Return rate (all): ${DASH_DATA.kpis.all.returnRate}%`);
```

- [ ] **Step 1.2: Verify build script runs without errors**

```bash
node scripts/build-data.js \
  "C:/Users/Pooja Gupta/Downloads/20220000 - MISC OPS DOCS/20260000 - AI COURSE/20260315 - SESSION/customers.csv" \
  "C:/Users/Pooja Gupta/Downloads/20220000 - MISC OPS DOCS/20260000 - AI COURSE/20260315 - SESSION/transactions.csv"
```

Expected output (exact numbers will vary):
```
ERROR: DATA_PLACEHOLDER sentinel not found in dashboard.html
```
(This error is expected — dashboard.html doesn't exist yet. It confirms the script runs and finds the CSV data correctly. Proceed to Task 2.)

---

### Task 2: Create dashboard.html scaffold

**Files:**
- Create: `dashboard.html`

- [ ] **Step 2.1: Create `dashboard.html` with full CSS, HTML structure, and DATA_PLACEHOLDER sentinel**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sales Analytics Dashboard</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"></script>
  <!-- DATA_PLACEHOLDER -->
<script>
  // ⚠️ Auto-generated by scripts/build-data.js — do not edit manually
  const DASH_DATA = null;
</script>
<!-- /DATA_PLACEHOLDER -->
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg:        #f5f7fa;
      --card:      #ffffff;
      --border:    #e2e8f0;
      --shadow:    0 1px 4px rgba(0,0,0,0.07);
      --indigo:    #4f46e5;
      --indigo2:   #6366f1;
      --indigo3:   #818cf8;
      --indigo4:   #a5b4fc;
      --indigo5:   #c7d2fe;
      --text:      #1e293b;
      --muted:     #64748b;
      --subtle:    #94a3b8;
      --green:     #4ade80;
      --amber:     #facc15;
      --red:       #ef4444;
      --green-bg:  #dcfce7;
      --green-txt: #16a34a;
      --red-bg:    #fee2e2;
      --red-txt:   #dc2626;
      --grey-bg:   #f1f5f9;
      --grey-txt:  #475569;
    }

    body {
      background: var(--bg);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: var(--text);
      padding: 20px;
      min-height: 100vh;
    }

    /* ── Header ── */
    .header {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 20px;
      margin-bottom: 16px;
      box-shadow: var(--shadow);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .header-title { font-size: 20px; font-weight: 700; color: var(--text); }
    .header-sub   { font-size: 12px; color: var(--muted); margin-top: 3px; }

    .year-tabs { display: flex; gap: 6px; }
    .tab {
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1.5px solid var(--border);
      color: var(--muted);
      background: var(--card);
      transition: all .15s;
    }
    .tab:hover  { border-color: var(--indigo3); color: var(--indigo); }
    .tab.active { background: var(--indigo); border-color: var(--indigo); color: #fff; }

    /* ── KPI Row ── */
    .kpi-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 18px;
      box-shadow: var(--shadow);
    }
    .kpi-label { font-size: 11px; color: var(--subtle); text-transform: uppercase; letter-spacing: .6px; margin-bottom: 8px; }
    .kpi-value { font-size: 26px; font-weight: 700; color: var(--text); line-height: 1; }
    .kpi-badge {
      display: inline-block;
      margin-top: 8px;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 10px;
      background: var(--green-bg);
      color: var(--green-txt);
    }
    .kpi-badge.red    { background: var(--red-bg);  color: var(--red-txt); }
    .kpi-badge.grey   { background: var(--grey-bg); color: var(--grey-txt); }
    .kpi-badge.down   { background: var(--red-bg);  color: var(--red-txt); }

    /* ── Section label ── */
    .section-label {
      font-size: 11px;
      font-weight: 700;
      color: var(--indigo);
      text-transform: uppercase;
      letter-spacing: .7px;
      margin-bottom: 10px;
      padding-left: 10px;
      border-left: 3px solid var(--indigo);
    }

    /* ── Chart card ── */
    .chart-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 18px;
      box-shadow: var(--shadow);
    }
    .chart-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: .5px;
      margin-bottom: 14px;
    }

    /* ── Grid layouts ── */
    .row-2-1   { display: grid; grid-template-columns: 2fr 1fr;       gap: 12px; margin-bottom: 16px; }
    .row-3     { display: grid; grid-template-columns: 1fr 1fr 1fr;   gap: 12px; margin-bottom: 16px; }

    /* ── Responsive ── */
    @media (max-width: 900px) {
      .kpi-row  { grid-template-columns: repeat(2, 1fr); }
      .row-2-1  { grid-template-columns: 1fr; }
      .row-3    { grid-template-columns: 1fr; }
    }
    @media (max-width: 480px) {
      .kpi-row  { grid-template-columns: 1fr; }
    }

    /* ── Footer ── */
    .footer {
      text-align: center;
      font-size: 11px;
      color: var(--subtle);
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
    }
  </style>
</head>
<body>

  <!-- Header -->
  <div class="header">
    <div>
      <div class="header-title">Sales Analytics Dashboard</div>
      <div class="header-sub" id="header-sub">Loading...</div>
    </div>
    <div class="year-tabs">
      <button class="tab" data-year="2021">2021</button>
      <button class="tab" data-year="2022">2022</button>
      <button class="tab" data-year="2023">2023</button>
      <button class="tab active" data-year="all">All</button>
    </div>
  </div>

  <!-- KPI Row -->
  <div class="kpi-row">
    <div class="kpi-card">
      <div class="kpi-label">Total Revenue</div>
      <div class="kpi-value" id="kpi-revenue">—</div>
      <div class="kpi-badge grey" id="kpi-revenue-badge">—</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Transactions</div>
      <div class="kpi-value" id="kpi-transactions">—</div>
      <div class="kpi-badge grey" id="kpi-transactions-badge">—</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Customers</div>
      <div class="kpi-value" id="kpi-customers">—</div>
      <div class="kpi-badge grey" id="kpi-customers-badge">—</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Return Rate</div>
      <div class="kpi-value" id="kpi-returnrate">—</div>
      <div class="kpi-badge red" id="kpi-returnrate-badge">—</div>
    </div>
  </div>

  <!-- Section 1: Revenue Performance -->
  <div class="section-label">Revenue Performance</div>
  <div class="row-2-1">
    <div class="chart-card">
      <div class="chart-title">Monthly Revenue (₹)</div>
      <canvas id="chart-monthly" height="120"></canvas>
    </div>
    <div class="chart-card">
      <div class="chart-title">Revenue by Category</div>
      <canvas id="chart-category" height="120"></canvas>
    </div>
  </div>

  <!-- Section 2: Customer Demographics -->
  <div class="section-label">Customer Demographics</div>
  <div class="row-3">
    <div class="chart-card">
      <div class="chart-title">Top 5 Cities by Revenue</div>
      <canvas id="chart-cities" height="140"></canvas>
    </div>
    <div class="chart-card">
      <div class="chart-title">Gender Split</div>
      <canvas id="chart-gender" height="140"></canvas>
    </div>
    <div class="chart-card">
      <div class="chart-title">Age Distribution</div>
      <canvas id="chart-age" height="140"></canvas>
    </div>
  </div>

  <!-- Section 3: Channels & Payments -->
  <div class="section-label">Channels &amp; Payments</div>
  <div class="row-3">
    <div class="chart-card">
      <div class="chart-title">Purchase Channel</div>
      <canvas id="chart-channel" height="140"></canvas>
    </div>
    <div class="chart-card">
      <div class="chart-title">Payment Methods</div>
      <canvas id="chart-payment" height="140"></canvas>
    </div>
    <div class="chart-card">
      <div class="chart-title">Return Rate by Category</div>
      <canvas id="chart-returns" height="140"></canvas>
    </div>
  </div>

  <div class="footer">
    Built from customers.csv + transactions.csv · Chart.js v4.4.4 · Deployed on Vercel
    <span id="footer-generated"></span>
  </div>

  <script>
    // ── Utilities ──────────────────────────────────────────────────────────
    function fmtRevenue(v) {
      if (v >= 1_000_000) return '₹' + (v / 1_000_000).toFixed(1) + 'M';
      if (v >= 1_000)     return '₹' + (v / 1_000).toFixed(1) + 'k';
      return '₹' + v.toFixed(0);
    }
    function fmtPct(v) { return v.toFixed(1) + '%'; }
    function fmtNum(v) { return v.toLocaleString(); }

    function yoyBadge(year, metric) {
      const prev = { '2022': '2021', '2023': '2022' };
      if (!prev[year]) return null;
      const cur  = DASH_DATA.kpis[year][metric];
      const last = DASH_DATA.kpis[prev[year]][metric];
      if (last === 0) return null;
      const pct = ((cur - last) / last * 100).toFixed(1);
      return { text: (pct >= 0 ? '+' : '') + pct + '%', up: pct >= 0 };
    }

    // ── KPI update ─────────────────────────────────────────────────────────
    function updateKPIs(year) {
      const k = DASH_DATA.kpis[year];

      document.getElementById('kpi-revenue').textContent      = fmtRevenue(k.revenue);
      document.getElementById('kpi-transactions').textContent = fmtNum(k.transactions);
      document.getElementById('kpi-customers').textContent    = fmtNum(k.customers);
      document.getElementById('kpi-returnrate').textContent   = fmtPct(k.returnRate);

      // Revenue badge
      const revBadge = document.getElementById('kpi-revenue-badge');
      if (year === 'all') {
        revBadge.textContent = DASH_DATA.meta.dateRange;
        revBadge.className   = 'kpi-badge grey';
      } else if (year === '2021') {
        revBadge.textContent = 'Baseline';
        revBadge.className   = 'kpi-badge grey';
      } else {
        const yoy = yoyBadge(year, 'revenue');
        if (yoy) {
          revBadge.textContent = yoy.text;
          revBadge.className   = 'kpi-badge' + (yoy.up ? '' : ' down');
        }
      }

      // Transactions badge
      const txBadge = document.getElementById('kpi-transactions-badge');
      if (year === 'all' || year === '2021') {
        txBadge.textContent = year === 'all' ? 'All years' : 'Baseline';
        txBadge.className   = 'kpi-badge grey';
      } else {
        const yoy = yoyBadge(year, 'transactions');
        if (yoy) { txBadge.textContent = yoy.text; txBadge.className = 'kpi-badge' + (yoy.up ? '' : ' down'); }
      }

      // Customers badge
      const custBadge = document.getElementById('kpi-customers-badge');
      custBadge.textContent = fmtNum(DASH_DATA.meta.totalCustomers) + ' total';
      custBadge.className   = 'kpi-badge grey';

      // Return rate badge (always red)
      const retBadge = document.getElementById('kpi-returnrate-badge');
      retBadge.textContent = 'Needs review';
      retBadge.className   = 'kpi-badge red';
    }

    // ── Chart.js colour palette ────────────────────────────────────────────
    const INDIGO = ['#4f46e5','#6366f1','#818cf8','#a5b4fc','#c7d2fe','#e0e7ff'];

    function returnColor(rate) {
      if (rate < 0.25) return '#4ade80';
      if (rate < 0.40) return '#facc15';
      return '#ef4444';
    }

    // ── Monthly Revenue chart (updated on year change) ─────────────────────
    let monthlyChart = null;

    function initMonthlyChart(year) {
      const data   = DASH_DATA.monthlyRevenue[year];
      const labels = data.map(d => d.label);
      const values = data.map(d => d.revenue);

      const ctx = document.getElementById('chart-monthly').getContext('2d');
      monthlyChart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Revenue (₹)',
            data: values,
            backgroundColor: '#4f46e5',
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => ' ' + fmtRevenue(ctx.parsed.y)
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 } } },
            y: {
              grid: { color: '#f1f5f9' },
              ticks: {
                font: { size: 10 },
                callback: v => fmtRevenue(v)
              }
            }
          }
        }
      });
    }

    function updateMonthlyChart(year) {
      const data   = DASH_DATA.monthlyRevenue[year];
      monthlyChart.data.labels                    = data.map(d => d.label);
      monthlyChart.data.datasets[0].data          = data.map(d => d.revenue);
      monthlyChart.update();
    }

    // ── Revenue by Category chart (all-time, no update needed) ────────────
    function initCategoryChart() {
      const data   = DASH_DATA.categoryRevenue;
      const ctx    = document.getElementById('chart-category').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.name),
          datasets: [{
            label: 'Revenue (₹)',
            data:  data.map(d => d.revenue),
            backgroundColor: INDIGO,
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: ctx => ' ' + fmtRevenue(ctx.parsed.x) } }
          },
          scales: {
            x: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 }, callback: v => fmtRevenue(v) } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } }
          }
        }
      });
    }

    // ── Top 5 Cities chart (all-time) ──────────────────────────────────────
    function initCitiesChart() {
      const data = DASH_DATA.cityRevenue;
      const ctx  = document.getElementById('chart-cities').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.city),
          datasets: [{
            label: 'Revenue (₹)',
            data:  data.map(d => d.revenue),
            backgroundColor: INDIGO,
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: ctx => ' ' + fmtRevenue(ctx.parsed.x) } }
          },
          scales: {
            x: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 }, callback: v => fmtRevenue(v) } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } }
          }
        }
      });
    }

    // ── Gender Donut chart (all-time) ──────────────────────────────────────
    function initGenderChart() {
      const data  = DASH_DATA.genderBreakdown;
      const total = data.reduce((s, d) => s + d.count, 0);
      const ctx   = document.getElementById('chart-gender').getContext('2d');
      new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: data.map(d => d.gender),
          datasets: [{
            data:            data.map(d => d.count),
            backgroundColor: ['#4f46e5', '#818cf8', '#c7d2fe'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          cutout: '60%',
          plugins: {
            legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 10 } },
            tooltip: {
              callbacks: {
                label: ctx => ` ${ctx.label}: ${fmtPct(ctx.parsed / total * 100)}`
              }
            }
          }
        }
      });
    }

    // ── Age Distribution chart (all-time) ──────────────────────────────────
    function initAgeChart() {
      const data = DASH_DATA.ageDistribution;
      const ctx  = document.getElementById('chart-age').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.bucket),
          datasets: [{
            label: 'Customers',
            data:  data.map(d => d.count),
            backgroundColor: '#6366f1',
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10 } } },
            y: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 } } }
          }
        }
      });
    }

    // ── Purchase Channel chart (all-time) ──────────────────────────────────
    function initChannelChart() {
      const data  = DASH_DATA.channelBreakdown;
      const total = data.reduce((s, d) => s + d.count, 0);
      const ctx   = document.getElementById('chart-channel').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.channel),
          datasets: [{
            label: 'Transactions',
            data:  data.map(d => d.count),
            backgroundColor: ['#4f46e5', '#a5b4fc'],
            borderRadius: 6,
            borderSkipped: false
          }]
        },
        options: {
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => ` ${fmtNum(ctx.parsed.y)} (${fmtPct(ctx.parsed.y / total * 100)})`
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 11 } } },
            y: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 } } }
          }
        }
      });
    }

    // ── Payment Methods chart (all-time) ───────────────────────────────────
    function initPaymentChart() {
      const data  = DASH_DATA.paymentMethods;
      const total = data.reduce((s, d) => s + d.count, 0);
      const ctx   = document.getElementById('chart-payment').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.method),
          datasets: [{
            label: 'Transactions',
            data:  data.map(d => d.count),
            backgroundColor: INDIGO,
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => ` ${fmtNum(ctx.parsed.x)} (${fmtPct(ctx.parsed.x / total * 100)})`
              }
            }
          },
          scales: {
            x: { grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 } } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } }
          }
        }
      });
    }

    // ── Return Rate by Category chart (all-time) ───────────────────────────
    function initReturnsChart() {
      const data = DASH_DATA.returnRateByCategory;
      const ctx  = document.getElementById('chart-returns').getContext('2d');
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: data.map(d => d.name),
          datasets: [{
            label: 'Return Rate',
            data:  data.map(d => Math.round(d.rate * 1000) / 10),  // convert to %
            backgroundColor: data.map(d => returnColor(d.rate)),
            borderRadius: 4,
            borderSkipped: false
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x.toFixed(1)}%` } }
          },
          scales: {
            x: {
              grid: { color: '#f1f5f9' },
              ticks: { font: { size: 10 }, callback: v => v + '%' },
              max: 100
            },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } }
          }
        }
      });
    }

    // ── Year tab switcher ──────────────────────────────────────────────────
    function setYear(year) {
      document.querySelectorAll('.tab').forEach(t => {
        t.classList.toggle('active', t.dataset.year === year);
      });
      updateKPIs(year);
      updateMonthlyChart(year);
    }

    // ── Bootstrap ─────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', () => {
      if (!DASH_DATA) {
        document.body.innerHTML = '<p style="padding:40px;color:red">Error: DASH_DATA not loaded. Run scripts/build-data.js first.</p>';
        return;
      }

      // Header subtitle
      document.getElementById('header-sub').textContent =
        `${DASH_DATA.meta.dateRange} · ${DASH_DATA.meta.totalCustomers} customers · 10 cities`;

      // Footer
      document.getElementById('footer-generated').textContent =
        ` · Data generated: ${DASH_DATA.meta.generatedAt}`;

      // Init all charts
      initMonthlyChart('all');
      initCategoryChart();
      initCitiesChart();
      initGenderChart();
      initAgeChart();
      initChannelChart();
      initPaymentChart();
      initReturnsChart();

      // KPIs default to 'all'
      updateKPIs('all');

      // Wire up tabs
      document.querySelectorAll('.tab').forEach(tab => {
        tab.addEventListener('click', () => setYear(tab.dataset.year));
      });
    });
  </script>
</body>
</html>
```

- [ ] **Step 2.2: Run build script again now that dashboard.html exists**

```bash
node scripts/build-data.js \
  "C:/Users/Pooja Gupta/Downloads/20220000 - MISC OPS DOCS/20260000 - AI COURSE/20260315 - SESSION/customers.csv" \
  "C:/Users/Pooja Gupta/Downloads/20220000 - MISC OPS DOCS/20260000 - AI COURSE/20260315 - SESSION/transactions.csv"
```

Expected output:
```
✅ dashboard.html updated with DASH_DATA
   Customers: 999
   Transactions: 3000
   All-time revenue: ₹[some number]
   Return rate (all): [some number]%
```

- [ ] **Step 2.3: Verify the DATA_PLACEHOLDER block was replaced in dashboard.html**

Open `dashboard.html` in a text editor and confirm that the line `const DASH_DATA = null;` has been replaced with `const DASH_DATA = { meta: { ... }, kpis: { ... }, ... };` containing real data.

- [ ] **Step 2.4: Commit**

```bash
git add dashboard.html scripts/build-data.js
git commit -m "feat: add sales dashboard with pre-computed DASH_DATA"
```

---

## Chunk 2: Verify Dashboard in Browser + Deploy

### Task 3: Smoke-test the dashboard locally

**Files:**
- Modify: `dashboard.html` (if any fixes needed)

- [ ] **Step 3.1: Open dashboard.html in a browser**

Open `dashboard.html` directly in Chrome/Edge (double-click the file or `start dashboard.html` from terminal).

Expected: Dashboard loads with all charts visible, KPI cards show real numbers, year tabs are clickable.

- [ ] **Step 3.2: Verify each section**

Check each element:
- [ ] Header shows title + subtitle with correct date range, customer count
- [ ] KPI row shows 4 cards with real numbers (not `—` or `null`)
- [ ] "All" tab is active by default
- [ ] Monthly Revenue chart shows 25 bars (Mar'21–Mar'23)
- [ ] Revenue by Category shows 6 horizontal bars
- [ ] Top Cities shows 5 horizontal bars
- [ ] Gender Split shows a doughnut with 3 segments + legend
- [ ] Age Distribution shows 5 (or 6 with "Other") bars
- [ ] Purchase Channel shows 2 side-by-side bars
- [ ] Payment Methods shows 5 horizontal bars
- [ ] Return Rate by Category shows 6 color-coded horizontal bars (green/amber/red)

- [ ] **Step 3.3: Verify year tab switching**

Click `2021` tab → Monthly chart should shrink to 10 bars (Mar'21–Dec'21), KPI values should change.
Click `2022` tab → 12 bars (Jan'22–Dec'22), KPI badge shows YoY % vs 2021.
Click `2023` tab → 3 bars (Jan'23–Mar'23), KPI badge shows YoY % vs 2022.
Click `All`  tab → returns to 25 bars, KPI badge shows "Mar 2021 – Mar 2023".

- [ ] **Step 3.4: Fix any issues found, re-run build script if needed, commit**

```bash
# If dashboard.html HTML/JS was changed (not data), just commit directly:
git add dashboard.html
git commit -m "fix: correct dashboard rendering issues"

# If build-data.js was changed, re-run it first:
node scripts/build-data.js <customers.csv> <transactions.csv>
git add dashboard.html scripts/build-data.js
git commit -m "fix: correct data computation in build script"
```

---

### Task 4: Deploy to Vercel

**Files:**
- None new — uses existing Vercel project linkage (`.vercel/project.json` already present)

- [ ] **Step 4.1: Ensure .gitignore excludes brainstorm temp files**

Add to `.gitignore` if not present:
```
.superpowers/
```

- [ ] **Step 4.2: Commit .gitignore update**

```bash
git add .gitignore
git commit -m "chore: ignore .superpowers brainstorm artifacts"
```

- [ ] **Step 4.3: Push to GitHub and deploy to Vercel**

Use the `vercel:deploy` skill to deploy. The project is already linked to Vercel (`.vercel/project.json` exists).

```bash
# Push to GitHub first
git push origin feature/claude-comparison-page
```

Then invoke the `vercel:deploy` skill to deploy to production.

- [ ] **Step 4.4: Verify live deployment**

After deploy completes, visit the Vercel deployment URL and append `/dashboard.html`. Confirm:
- All charts load correctly
- Year tabs work
- No console errors (open browser DevTools → Console)

---

## Summary

| Task | Files | Output |
|------|-------|--------|
| 1 | `scripts/build-data.js` | CSV parser + DASH_DATA computation |
| 2 | `dashboard.html` | Full dashboard scaffold with all charts + JS |
| 3 | — | Local smoke test, all charts verified |
| 4 | — | Live on Vercel at `/dashboard.html` |
