# Sales Analytics Dashboard — Design Spec
**Date:** 2026-03-22
**Status:** Approved

## Overview

A single-page HTML sales analytics dashboard built from two CSV data sources and deployed as a static site on Vercel (and committed to GitHub). All data is pre-computed by a Node.js build script and the results are embedded directly into `dashboard.html` as inline `<script>` constants. Charts are rendered with Chart.js v4.4.4 loaded from CDN.

---

## Data Sources

| File | Rows | Fields |
|------|------|--------|
| `customers.csv` | 999 | Customer_ID, Customer_Name, Customer_Email, Customer_Number, Age, Gender, Location |
| `transactions.csv` | 3,000 | Transaction_ID, Date_of_Purchase, Customer_ID, Product_Category, Product_Name, Units, Price, Discounts, Returned, Mode_of_Payment, Purchase_Channel |

- **Date range:** March 2021 – March 2023
- **Cities:** Mumbai, Delhi, Bangalore, Chennai, Pune, Hyderabad, Kolkata, Jaipur, Ahmedabad, Surat
- **Categories:** Electronics, Automotive, Fashion, Home, Toys, Books
- **Payment methods:** UPI, Credit Card, Debit Card, Cash, Net Banking
- **Channels:** Online, In-store

### Field Semantics

- **`Price`** — total transaction value in ₹ (not per-unit; varies per transaction)
- **`Discounts`** — absolute ₹ amount deducted from Price
- **`Revenue formula`** — `Price − Discounts` per transaction (Units field is informational only)
- **`Returned`** — string literal `"TRUE"` or `"FALSE"` (parse with `=== "TRUE"`)
- **`Date_of_Purchase`** — format `DD-MM-YYYY`

---

## Visual Style

- **Theme:** Clean Light — white cards on `#f5f7fa` background, indigo (`#4f46e5`) primary accent
- **Typography:** System sans-serif stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`)
- **Charts:** Chart.js v4.4.4 via CDN (`https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js`)
- **Cards:** White background, `border: 1px solid #e2e8f0`, `box-shadow: 0 1px 4px rgba(0,0,0,0.07)`

---

## Layout: Overview First

```
┌───────────────────────────────────────────────────────────────────┐
│  Header: "Sales Analytics Dashboard" + date range subtitle        │
│  Year tabs: [ 2021 ] [ 2022 ] [ 2023 ] [ All ]                   │
├──────────┬──────────┬──────────┬──────────────────────────────────┤
│  Revenue │  Txns    │ Customers│  Return Rate                     │  ← KPI row
├──────────┴──────────┴──────────┴──────────────────────────────────┤
│  Monthly Revenue Bar Chart (2/3 width)  │ Revenue by Category     │  ← Section 1
├─────────────────────┬──────────────────┬────────────────────────   │
│  Top Cities Revenue │  Gender Donut    │  Age Distribution Bars   │  ← Section 2
├─────────────────────┼──────────────────┼──────────────────────────┤
│  Channel Split Bar  │  Payment Methods │  Return Rate by Category │  ← Section 3
└─────────────────────┴──────────────────┴──────────────────────────┘
```

---

## Year Filter Behaviour

The year tabs (`2021`, `2022`, `2023`, `All`) filter the following elements:
- All four KPI card values
- Monthly Revenue Bar Chart

The following charts are **always all-time** (unaffected by year tabs):
- Revenue by Category
- Top Cities by Revenue
- Gender Split
- Age Distribution
- Purchase Channel Split
- Payment Methods
- Return Rate by Category

---

## Sections & Metrics

### Header
- Title: "Sales Analytics Dashboard"
- Subtitle: "Mar 2021 – Mar 2023 · 999 customers · 10 cities"
- Year filter tabs: `2021` | `2022` | `2023` | `All` (default: `All`)

### KPI Row (4 cards — filtered by year tab)
1. **Total Revenue** — `SUM(Price − Discounts)` for selected year — YoY badge (see below)
2. **Total Transactions** — count of rows for selected year
3. **Total Customers** — count of distinct Customer_IDs in transactions for selected year
4. **Return Rate** — `COUNT(Returned="TRUE") / COUNT(*)` for selected year — red badge

**YoY badge rules:**
- Tab `2022`: compare to 2021 → show `+X%` / `−X%` in green/red
- Tab `2023`: compare to 2022 → show `+X%` / `−X%` in green/red
- Tab `2021`: no prior year in dataset → show "Baseline" badge (neutral grey)
- Tab `All`: show the total date range instead of a YoY badge → "Mar 2021 – Mar 2023"

### Section 1: Revenue Performance
**Monthly Revenue Bar Chart (Chart.js Bar)**
- X-axis: months
- Y-axis: ₹ revenue (formatted as `₹X.Xk` or `₹X.XM`)
- Filtered by year tab:
  - `2021`: 10 bars (Mar–Dec 2021; Jan–Feb 2021 absent from data)
  - `2022`: 12 bars (Jan–Dec 2022)
  - `2023`: 3 bars (Jan–Mar 2023)
  - `All`: 25 bars (Mar 2021 → Mar 2023, labelled `Mar'21`, `Apr'21`, … `Mar'23`)
- Bars for months with no data show zero height (not hidden)

**Revenue by Category (Chart.js Horizontal Bar — all-time)**
- 6 categories sorted by ₹ revenue descending
- Labels show category name + ₹ value

### Section 2: Customer Demographics (all-time)
**Top 5 Cities by Revenue (Chart.js Horizontal Bar)**
- Ranked by total `SUM(Price − Discounts)` for transactions linked to customers in that city
- Shows ₹ values

**Gender Split (Chart.js Doughnut)**
- Segments: Male, Female, Other — from `customers.csv` Gender field
- Shows % labels

**Age Distribution (Chart.js Bar)**
- Buckets: `18–24`, `25–34`, `35–44`, `45–54`, `55–64`
- Ages below 18 or above 64: grouped into an `Other` bucket and shown if non-zero
- Source: `customers.csv` Age field (customer demographics, not transaction-level)

### Section 3: Channels & Payments (all-time)
**Purchase Channel (Chart.js Bar — single grouped bar pair)**
- Two bars side-by-side: `Online` count and `In-store` count
- X-axis label: "Channel", showing absolute counts and % label on each bar

**Payment Methods (Chart.js Horizontal Bar)**
- 5 methods ranked by transaction count descending
- Shows count + %

**Return Rate by Category (Chart.js Horizontal Bar)**
- 6 categories, `COUNT(Returned="TRUE") / COUNT(*)` per category
- Bar color: green (`#4ade80`) for <25%, amber (`#facc15`) for 25–40%, red (`#ef4444`) for >40%

---

## Architecture

### Files
```
/
├── index.html                        ← existing Claude comparison page (unchanged)
├── dashboard.html                    ← sales analytics dashboard (hand-edited HTML)
├── scripts/
│   └── build-data.js                 ← Node.js script; run once to embed data into dashboard.html
└── docs/superpowers/specs/
    └── 2026-03-22-sales-dashboard-design.md
```

### Data Embedding Strategy
`build-data.js` reads both CSVs, computes all aggregations, then **writes the computed data directly into `dashboard.html`** by replacing a sentinel comment block:

```html
<!-- DATA_PLACEHOLDER -->
<script>
  // ⚠️ Auto-generated by scripts/build-data.js — do not edit manually
  const DASH_DATA = { ... };
</script>
<!-- /DATA_PLACEHOLDER -->
```

This keeps the dashboard as a **single self-contained HTML file** with no external data dependency.

### `DASH_DATA` Object Schema
```js
const DASH_DATA = {
  meta: {
    generatedAt: "2026-03-22",         // ISO date string
    totalCustomers: 999,               // int
    totalTransactions: 3000,           // int
    dateRange: "Mar 2021 – Mar 2023"   // string
  },

  // KPIs per year — keys: "2021", "2022", "2023", "all"
  kpis: {
    "2021": { revenue: 0.0, transactions: 0, customers: 0, returnRate: 0.0 },
    "2022": { revenue: 0.0, transactions: 0, customers: 0, returnRate: 0.0 },
    "2023": { revenue: 0.0, transactions: 0, customers: 0, returnRate: 0.0 },
    "all":  { revenue: 0.0, transactions: 0, customers: 0, returnRate: 0.0 }
  },

  // Monthly revenue — keys: "2021", "2022", "2023", "all"
  // Each value is an array of { label: "Mar'21", revenue: 0.0 }
  monthlyRevenue: {
    "2021": [ { label: "Mar'21", revenue: 0.0 }, ... ],
    "2022": [ { label: "Jan'22", revenue: 0.0 }, ... ],
    "2023": [ { label: "Jan'23", revenue: 0.0 }, ... ],
    "all":  [ { label: "Mar'21", revenue: 0.0 }, ... ]   // 25 entries
  },

  // All-time arrays (not year-filtered)
  categoryRevenue: [
    { name: "Electronics", revenue: 0.0 }, ...          // sorted desc
  ],

  cityRevenue: [
    { city: "Mumbai", revenue: 0.0 }, ...               // top 5 sorted desc
  ],

  genderBreakdown: [
    { gender: "Female", count: 0 }, ...
  ],

  ageDistribution: [
    { bucket: "18–24", count: 0 },
    { bucket: "25–34", count: 0 },
    { bucket: "35–44", count: 0 },
    { bucket: "45–54", count: 0 },
    { bucket: "55–64", count: 0 },
    { bucket: "Other", count: 0 }     // omit if count === 0
  ],

  channelBreakdown: [
    { channel: "Online", count: 0 },
    { channel: "In-store", count: 0 }
  ],

  paymentMethods: [
    { method: "UPI", count: 0 }, ...                    // sorted desc
  ],

  returnRateByCategory: [
    { name: "Electronics", rate: 0.0 }, ...             // rate as 0–1 float
  ]
};
```

### Deployment
1. Run `node scripts/build-data.js` locally — this rewrites the `<!-- DATA_PLACEHOLDER -->` block in `dashboard.html`
2. Commit `dashboard.html` to GitHub `main` branch
3. Vercel auto-deploys on push — **no Vercel build command needed** (dashboard.html is already built)
4. Dashboard available at `https://<project>.vercel.app/dashboard.html`

> **Note:** The build step is manual. `scripts/build-data.js` must be run and `dashboard.html` committed before pushing if data has changed.

---

## Constraints & Decisions
- **Single HTML file** — all data and logic inlined; no external JS files at runtime
- **No bundler, no npm at runtime** — Chart.js v4.4.4 from jsDelivr CDN only
- **Year filter** — pure client-side JS, swaps pre-computed arrays into Chart.js instances
- **Existing `index.html` unchanged**
- **Currency:** ₹ (Indian Rupees)
- **Revenue formula:** `Price − Discounts` per transaction row

---

## Out of Scope
- User authentication
- Real-time data refresh
- Backend API
- Mobile-first layout (responsive grid collapses to single column on narrow screens)
- Filters beyond year tabs
- Export / download functionality
