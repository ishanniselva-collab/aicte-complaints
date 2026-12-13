# AICTE Complaint Dashboard — SIH26264

An integrated dashboard for monitoring and tracking institution-related complaint/grievance cases across all AICTE Bureaus and Cells. Provides a single source of truth for complaint management with AI-assisted cross-bureau overlap detection, SLA monitoring, and comprehensive reporting.

---

## Features

### Core
- Centralized complaint registration and tracking across all AICTE Bureaus (RB, PGRC, etc.)
- Full status workflow — Pending → Under Process → Transferred → Escalated → Disposed → Reopen (admin)
- Institution Profile page — consolidated complaint history per institution with stats and SLA filter
- Complete action timeline — every status change, remark, transfer, and escalation logged with timestamps
- Search and filters — by institution name, AICTE ID, case ID, bureau, region, category, status, date range
- Role-based access control — 6 roles with scoped data visibility; dashboard stats scoped per role

### AI-Assisted Overlap Detection
- **Three-pass detection:**
  - **Pass 1 (Cross-bureau):** Same institution handled by different bureaus → `Exact Match` badge (blue)
  - **Pass 1b (Same-bureau):** Multiple complaints for same institution in same bureau → `Possible Duplicate` badge (yellow)
  - **Pass 2 (Fuzzy):** Similar institution names using `pg_trgm` similarity > 0.5 → `AI-Detected` badge (purple)
- Overlap alerts shown on dashboard, case list, case detail, and dedicated Overlap Alerts page
- Notifications sent to all involved officers and admins on overlap detection
- Resolve overlaps with a coordination note — resolution stored with full audit trail

### Dashboard & Monitoring
- Role-scoped dashboard — each officer sees only their bureau/region's stats and workload
- Bureau workload bar chart, status distribution pie chart
- SLA breached cases panel with days-overdue count
- Pending case reminders — cases pending 15+ days flagged on dashboard
- Scheduled daily SLA reminders — cron job at 8 AM pushes bell notifications for cases due within 3 days

### Reports & Analytics
- Bureau-wise, Region-wise, Institution-wise, Ageing Analysis, and Overlap reports
- **Period filters** (All Time / Monthly / Quarterly / Yearly) on all report types
- **PDF and CSV export** for every report tab
- Disposal rate calculated per bureau and region

### Notifications
- In-app bell notifications for: case assignments, overlap alerts, escalations, SLA reminders
- Colour-coded by type — overlap (red), escalation (orange), SLA reminder (yellow)
- Escalations automatically notify all senior management and admin users

### Admin Tools
- **User Management** — add, edit, activate/deactivate users, reset passwords
- **Institution Management** — add and edit institutions directly from the browser (no SQL needed)

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 + Vite + Tailwind CSS + Recharts + jsPDF |
| Backend | Node.js + Express 4 + node-cron |
| Database | PostgreSQL (with `pg_trgm` extension for fuzzy matching) |
| Auth | JWT (jsonwebtoken) + bcryptjs |
| File Upload | Multer (disk storage, max 5 MB) |

---

## Project Structure

```
complaint-dashboard/
├── client/                    # React frontend (port 5174)
│   └── src/
│       ├── pages/             # Dashboard, ComplaintsList, ComplaintDetail,
│       │                      # NewComplaint, OverlapAlerts, Reports,
│       │                      # InstitutionProfile, InstitutionManagement,
│       │                      # UserManagement, Login
│       ├── components/        # Navbar, ProtectedRoute, StatusBadge
│       ├── context/           # AuthContext (JWT + role state)
│       ├── utils/             # exportUtils.js (CSV + PDF helpers)
│       └── api/               # Axios API calls
└── server/                    # Node/Express backend (port 5002)
    ├── controllers/           # authController, complaintController,
    │                          # adminController, reportsController
    ├── routes/                # auth, complaints, admin, reports
    ├── middleware/            # JWT verify + requireRole
    ├── jobs/                  # slaReminder.js (daily cron job)
    ├── migrations/            # 001_ai_overlap.sql, 002_add_is_active.sql
    ├── uploads/               # File attachments (auto-created on startup)
    ├── schema.sql
    └── seed.js
```

---

## Setup Instructions

### Prerequisites
- Node.js v18+
- PostgreSQL 13+ (`pg_trgm` is a bundled extension — no separate install needed)

### 1. Database Setup

```bash
createdb complaint_dashboard
psql -U <your_postgres_username> complaint_dashboard < server/schema.sql
psql -U <your_postgres_username> complaint_dashboard < server/migrations/003_govt_portal.sql
```

> `schema.sql` automatically enables `pg_trgm`, creates all tables, and adds indexes.

### 2. Backend Setup

```bash
cd server
cp .env.example .env
```

Edit `.env` with your values:
```
PORT=5002
DB_HOST=localhost
DB_PORT=5432
DB_NAME=complaint_dashboard
DB_USER=your_postgres_username
DB_PASSWORD=your_postgres_password
JWT_SECRET=your_secret_key_here
SLA_DAYS=30
```

```bash
npm install
npm run dev
```

Server runs at `http://localhost:5002`

On startup you will see:
```
Complaint Dashboard server running on port 5002
[SLA Reminder] Daily 8 AM reminder job scheduled.
```

> The `uploads/` directory is created automatically on first startup if it does not exist.

### 3. Frontend Setup

```bash
cd client
npm install
npm run dev
```

Frontend runs at `http://localhost:5174`

### 4. Load Sample Data (recommended for demo)

```bash
cd server
node seed.js
```

This creates 6 institutions, complaints across bureaus, overlap flags, and 5 user accounts.

---

## Migrations (existing databases only)

If your database was created before the latest changes, run these once:

```bash
# Enables pg_trgm + adds match_type column for AI overlap detection
psql -U <your_postgres_username> -d complaint_dashboard -f server/migrations/001_ai_overlap.sql

# Adds is_active column to users table (required for User Management)
psql -U <your_postgres_username> -d complaint_dashboard -f server/migrations/002_add_is_active.sql
```

> Fresh installs using `schema.sql` do **not** need 001 or 002, but **do** need 003 (see Database Setup). Existing databases need 003 too.

---

## User Roles & Login Credentials

| Role | Access |
|------|--------|
| `admin` | Full access — all cases, all bureaus, user & institution management, reopen disposed cases |
| `rb_officer` | RB bureau cases and dashboard only |
| `pgrc_officer` | PGRC bureau cases and dashboard only |
| `bureau_officer` | Their assigned bureau only |
| `regional_officer` | Their region only |
| `senior_management` | Read-only — all cases and reports, no create/edit/update |

### Demo Login Credentials (after running seed.js)

| Role | Email | Password |
|------|-------|----------|
| **Admin** | `admin@aicte.in` | `admin123` |
| RB Officer | `rb.officer@aicte.in` | `password123` |
| PGRC Officer | `pgrc.officer@aicte.in` | `password123` |
| Bureau Officer | `bureau.officer@aicte.in` | `password123` |
| Senior Management | `senior@aicte.in` | `password123` |

> Use **Admin** to demonstrate the full feature set. Use **RB Officer** or **Senior Management** to demonstrate role-based scoping.

---

## Demo Script

1. **Login as Admin** → dashboard shows 7 stat cards (total, pending, under process, transferred, escalated, disposed, SLA breached)
2. **Register a case** for "ABC Engineering College" → assign to PGRC
3. **Register another case** for the same institution → assign to RB → overlap alert banner appears on dashboard automatically
4. **Open Overlap Alerts** → see cross-bureau alert → click "Mark Resolved" → enter coordination note
5. **Open a case** → Actions tab → update status → escalate → check notification bell for escalation alert
6. **Check Activity Timeline** on the case → shows full chronological history of every action
7. **Open Institution Profile** → click any stat card to filter cases by status or SLA breach
8. **Open Reports** → Bureau-wise tab → export CSV or PDF
9. **Login as RB Officer** → dashboard shows only RB cases and stats (role scoping)
10. **Login as Senior Management** → no create/edit buttons visible anywhere (read-only)

---

## Problem Statement

**SIH26264** — Integrated Dashboard for Monitoring and Tracking Institution-Related Complaint Cases Across AICTE Bureaus/Cells  
Organization: AICTE, Ministry of Education, Government of India
