# Additive Manufacturing Pricing Engine

A browser-based pricing tool for 3D printing / additive manufacturing jobs. No server required — open `index.html` directly.

## Features

**Machines**
- Configure multiple machines (FDM, SLA, SLS, Metal AM)
- Straight-line amortization: purchase price, installation, residual value, expected lifespan
- Budgeted or actual maintenance cost per hour
- Operator hourly rate and power draw

**New Quote (live calculation)**
- Primary material: preset library (PLA, ABS, PETG, TPU, Nylon, PC, ASA, CF variants, resins, metal powders) or fully custom
- Support material: PVA, HIPS, breakaway, or custom; toggle on/off
- Cost units: $/g, $/kg, $/mL, $/L, $/lb
- Machine run time → amortization + maintenance allocation + energy cost
- Setup time + post-processing time → labor cost at operator rate
- Shipping and miscellaneous costs
- Overhead % and profit margin %
- Live cost breakdown bar chart and itemized panel
- Save & print

**Maintenance Log**
- Log events by category: Scheduled PM, Unscheduled Repair, Consumable, Upgrade, Inspection
- Tracks cost and machine hours at each event
- Auto-computes actual maintenance cost/hr (overrides budget rate once data exists)
- Dashboard stats: total cost, actual $/hr, amortization rate, combined $/hr

**Quote History**
- All saved quotes with full itemized breakdown
- Expandable rows, printable

## Usage

Open `index.html` in any modern browser. All data is saved to `localStorage`.

## Cost Formula

```
Selling Price = (Material + Machine Amort + Maintenance + Energy + Labor + Shipping + Misc)
                × (1 + Overhead%)
                ÷ (1 − Profit Margin%)

Amortization/hr = (Purchase + Installation − Residual) ÷ Expected Lifespan Hours
Maintenance/hr  = Actual log total ÷ Hours used  (or Annual Budget ÷ Annual Hours)
```
