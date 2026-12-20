# NEXAPLAY — Digital Draw Entertainment Platform

NEXAPLAY is a responsive, television-ready digital number-draw entertainment and multi-tenant venue platform built with React, TypeScript, Tailwind CSS, Firebase Authentication, and Cloud Firestore.

> **Scope Notice**: NEXAPLAY operates strictly as a non-cash entertainment and software-management platform. Real-money wagering, deposits, withdrawals, and cash-prize workflows are intentionally excluded.

## Platform Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion animations, Lucide icons, `qrcode.react`
- **Database & Auth**: Cloud Firestore (`firebase-blueprint.json`) + Google Sign-In via Firebase Authentication
- **Security Rules**: Hardened ABAC/RBAC rules (`firestore.rules`) validated with `@firebase/eslint-plugin-security-rules`

### Key Modules

1. **Main Dashboard (`src/components/MainDashboard.tsx`)**: Brand header, live system clock, active draw preview, KPI metrics, quick navigation, recent ticket records, and notifications.
2. **TV Display (`src/components/TvDisplayView.tsx`)**: Isolated full-screen 1–80 broadcast board with animated ball reveals, Web Audio API chimes, countdown timer, fullscreen toggle, and non-cash entertainment match announcements.
3. **Digital Ticket Interface (`src/components/DigitalTicketView.tsx`)**: Interactive 1–80 grid (1–10 selections), Quick Pick helpers, QR-enabled digital ticket card, voiding, and searchable ticket history.
4. **Print Layout (`src/components/PrintLayoutView.tsx`)**: Dedicated print preview supporting A4/PDF sheets and 80mm thermal slips with QR record verification and `window.print()` media rules.
5. **Draw & Results History (`src/components/DrawAndResultsView.tsx`)**: Separates current scheduled/live draws from completed historical records and official verified results.
6. **User Management (`src/components/UserManagementView.tsx`)**: Self-service profile management, PII isolation (`/users/{uid}/private/info`), personal activity logs, and admin directory controls.
7. **Administrator Dashboard (`src/components/AdminDashboardView.tsx`)**: Protected draw operations console (create draw, draw unique non-duplicate balls, complete & verify outcomes), broadcast alerts, and immutable audit logs.
8. **System Owner Dashboard (`src/components/SystemOwnerView.tsx`)**: Multi-tenant client platform provisioning, software licensing & activation records, global branding/color customization, software release channels, and support management.
9. **Settings & Recovery (`src/components/SettingsView.tsx`)**: Broadcast audio/display preferences and JSON snapshot backup export with checksum logging.

## Installation & Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Verify TypeScript and build:
   ```bash
   npm run lint
   npm run build
   ```
3. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Security & Firestore Rules Verification

Audit `firestore.rules` using ESLint:
```bash
npx eslint firestore.rules
```

Before deploying broadly, review `firestore.rules` and `firebase-blueprint.json` to ensure role assignments and collection limits match your production policies.
