# NEXAPLAY Deployment & Operations Guide

## 1. Prerequisites
- Node.js 20+ and npm 10+
- Configured Firebase project (`firebase-applet-config.json` present at project root)
- Google Sign-In enabled in Firebase Authentication

## 2. Environment Variables
Keep secrets out of client bundles. Reference `.env.example`:
- `APP_URL`: Deployed public origin URL.
- `GEMINI_API_KEY` (if server extensions are used): Never exposed in client code.

## 3. Security Rules Validation & Deployment
Before publishing changes to the Firestore data model:
1. Update `firebase-blueprint.json`, `DRAFT_firestore.rules`, and `firestore.rules` together.
2. Run ESLint security audit against the rules file:
   ```bash
   npx eslint firestore.rules
   ```
3. Deploy rules to your Firebase project via the Firebase deployment step or CLI:
   ```bash
   firebase deploy --only firestore:rules
   ```

## 4. Production Build Verification
Install dependencies and run full TypeScript & bundle build checks:
```bash
npm install
npm run lint
npm run build
```

The production static bundle is emitted to `dist/`. Serve with HTTPS enabled so `signInWithPopup`, Fullscreen API, and Web Audio API operate cleanly across desktop browsers, Android, iOS, and smart television browsers.

## 5. Large-Screen TV Display Setup
1. Sign in on the lobby/venue display terminal using an authorized terminal account.
2. Open **TV Display** from the main navigation or top action bar.
3. Toggle **Hide Toolbar (Clean Lobby Display)** and **Fullscreen** (`Maximize`) for dedicated spectator readability from a distance.
4. Configure chime audio and history strip visibility globally under **Settings**.
