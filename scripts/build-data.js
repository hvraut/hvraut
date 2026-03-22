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
    rate: Math.round((returned / total) * 10000) / 10000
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
if (!fs.existsSync(dashPath)) {
  console.error('ERROR: DATA_PLACEHOLDER sentinel not found in dashboard.html');
  process.exit(1);
}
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
