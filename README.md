# VendorFlow AI — Intelligent Vendor Onboarding & Verification Automation (PS-2)

> **End-to-End Automated Vendor Onboarding with Real External Verification Adapters, Cross-Document Consistency, Fraud Detection, Live 10-Stage SSE Execution, Admin Console, and Explainable Decisions**

VendorFlow AI is an enterprise MERN + AI vendor verification platform built for **PS-2: Vendor Onboarding — From Submission to Approval**. It extracts structured identifiers and metadata from uploaded PDFs, verifies identifiers via modular external verification APIs, runs cross-document and fraud checks, executes a deterministic decision engine with an auditable 10-stage live pipeline, and generates explainable vendor follow-ups with admin review controls.

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                         React + Vite Frontend                        │
│     (Tailwind CSS + React Router + Axios + EventSource SSE + Modal)  │
│                                                                      │
│  ┌──────────────┐  ┌────────────────┐  ┌──────────────────────────┐  │
│  │  Dashboard   │  │ Submit Vendor  │  │  All Vendors Directory   │  │
│  │ (KPIs, Chart │  │ (Form + 3 PDF  │  │  (GST/MCA/Bank Status,   │  │
│  │ & Providers) │  │ Upload/Preview)│  │   Manual Review Filter)  │  │
│  └──────────────┘  └───────┬────────┘  └─────────────┬────────────┘  │
│                            │                         │               │
│                 ┌──────────▼─────────────────────────▼─────────┐     │
│                 │   Live 10-Stage Workflow & Admin Console     │     │
│                 │  (SSE Live Stream, 4-Layer Checks, PDF Modal │     │
│                 │   Resubmission, Comms, Audit Trail)          │     │
│                 └──────────────────────────────────────────────┘     │
└────────────────────────────────────┬─────────────────────────────────┘
                                     │ REST API + SSE (/api/*, /uploads/*)
┌────────────────────────────────────▼─────────────────────────────────┐
│                          Express.js Backend                          │
│                                                                      │
│  10-Stage Live Orchestrator (workflowService.js + EventEmitter SSE)  │
│  ├─ 1. Submission Received      ├─ 6. Bank Verification (IFSC/Penny) │
│  ├─ 2. Document Upload Check    ├─ 7. Cross-Document Consistency     │
│  ├─ 3. PDF Text + SHA-256 + Sig ├─ 8. Fraud & PDF Anomaly Checks     │
│  ├─ 4. GST Verification         ├─ 9. Decision Engine + Gemini AI    │
│  └─ 5. MCA CIN/LLPIN Check      └─ 10. Final Decision & Audit Trail  │
└────────────────────────────────────┬─────────────────────────────────┘
                                     │
       ┌─────────────────────────────┼─────────────────────────────┐
       ▼                             ▼                             ▼
┌──────────────┐           ┌──────────────────┐          ┌────────────────┐
│   MongoDB    │           │ External KYB API │          │  Google Gemini │
│  (Vendors +  │           │ • Razorpay IFSC  │          │   (Explain &   │
│  Workflows + │           │ • Cashfree Suite │          │ Follow-Up Only)│
│  Audit Log)  │           │ • Sandbox.co.in  │          │                │
└──────────────┘           └──────────────────┘          └────────────────┘
```

---

## External Verification Providers Researched & Integrated

| Capability | Provider / Endpoint | Access & Credentials | Behavior When Unconfigured |
|---|---|---|---|
| **IFSC Branch Lookup** | **Razorpay Public IFSC API** (`GET https://ifsc.razorpay.com/{ifsc}`) | Free public RBI/NPCI-sourced API; **no credentials required** | Runs live automatically (`200` returns bank/branch; `404` flags invalid IFSC) |
| **GSTIN Verification** | **Cashfree Verification Suite** (`POST /verification/gstin`) or **Sandbox.co.in** (`POST /gst/compliance/public/gstin/verify`) | Commercial/Sandbox API keys (`CASHFREE_CLIENT_ID`/`SECRET` or `SANDBOX_API_KEY`/`SECRET`); official GSTN restricts open REST access to empanelled GSPs | Local Mod-36 checksum runs first; if external provider unconfigured, marks `PENDING` (`unconfigured`) and **never fakes `VERIFIED`** |
| **Company Registration (CIN / LLPIN)** | **Cashfree** (`POST /verification/cin`) or **Sandbox.co.in** (`POST /kyc/mca/company/master-data`) | Same Cashfree or Sandbox credentials; MCA does not expose an open unauthenticated REST API | Local 21-char CIN / 7-char LLPIN regex runs; if external provider unconfigured, marks `PENDING` for manual review |
| **Bank Account Penny-Drop** | **Cashfree** (`POST /verification/bank-account/sync`) or **Sandbox.co.in** (`GET /bank/{ifsc}/accounts/{account}/penniless-verify`) | Same Cashfree or Sandbox credentials | Live IFSC branch verified via Razorpay; full account ownership marked `PENDING` until penny-drop provider is configured |

> **Strict Safety Guarantee:** A correctly formatted GSTIN, CIN, or IFSC + account number is **never** automatically considered verified or approved without external confirmation. Outages, timeouts, or 401 auth errors route safely to **`PENDING` (Manual Review)** rather than false rejections or approvals.

---

## Quick Start

### 1. Backend Setup
```bash
cd backend
npm install
```

Configure `backend/.env` (see [backend/.env.example](file:///c:/Users/dhruv/Desktop/new%20folder/backend/.env.example)):
```env
PORT=5000
MONGODB_URI=mongodb://localhost:27017/vendorflow
GEMINI_API_KEY=your_gemini_api_key_here

# Optional live external verification credentials (Cashfree or Sandbox)
VERIFICATION_PROVIDER=auto
VERIFICATION_TIMEOUT_MS=10000
CASHFREE_ENV=sandbox
CASHFREE_CLIENT_ID=your_cashfree_client_id_here
CASHFREE_CLIENT_SECRET=your_cashfree_client_secret_here
SANDBOX_BASE_URL=https://api.sandbox.co.in
SANDBOX_API_KEY=your_sandbox_api_key_here
SANDBOX_API_SECRET=your_sandbox_api_secret_here
```

Run backend verification tests (32 unit & pipeline scenario tests, including live IFSC & provider retry/outage tests):
```bash
npm test
```

Seed the 4 synthetic PS-2 case-study demo applications:
```bash
npm run seed
```

Start the backend server:
```bash
npm run dev
```

### 2. Frontend Setup *(new terminal)*
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:3000**.

---

## Key Features Implemented

1. **In-Page PDF Preview Across All Upload & Document Views**:
   - Reusable `PdfUploadField` + `PdfPreviewModal` using `URL.createObjectURL` / `URL.revokeObjectURL` for local files and same-origin `/uploads` streaming for submitted documents, with Download, Close, Escape dismissal, and graceful 404 handling.
2. **Independent Document & Identifier Verification**:
   - **GSTIN**: 15-character structural check, state code validation, Mod-36 checksum validation, plus Cashfree/Sandbox live lookup & legal name matching.
   - **Company Registration**: 21-char CIN / 7-char LLPIN validation plus Cashfree/Sandbox MCA lookup.
   - **Bank Account**: Live RBI/Razorpay IFSC branch verification plus Cashfree/Sandbox penny-drop ownership verification; bank account numbers are masked (`**********7890`) in API responses, LLM prompts, and workflow logs, and hashed via HMAC-SHA256 for secure reuse checks.
3. **Document Authenticity & Fraud Detection**:
   - Computes SHA-256 hashes per PDF, inspects PDF headers, digital signature markers (`/Sig`, `/ByteRange`), metadata/editing-tool anomalies via `pdf-lib`, duplicate PDF uploads, and reused GSTIN/CIN/bank identifiers across applications.
   - Explicitly tracks the **4-layer distinction**: Extracted from Document, Matched Form, Externally Verified, and Document Authenticity Verified.
4. **Cross-Document Normalization Engine**:
   - Canonicalizes legal suffixes (`Pvt Ltd` vs `Private Limited`, `Ltd` vs `Limited`, punctuation, casing) while still flagging substantive legal name mismatches (`ABC Technologies Pvt Ltd` vs `XYZ Technologies Pvt Ltd`).
5. **Live 10-Stage SSE Execution View**:
   - Real-time `EventSource` stream (`/api/vendors/:id/workflow/stream`) with polling fallback displaying meaningful states (`Waiting`, `Processing`, `Completed`, `Failed`, `Requires review`), timestamps, durations, warnings, and structured outputs.
6. **Admin Console, Communication & Resubmission**:
   - Admin actions (`Approve`, `Reject`, `Request Info`, `Manual Review`, `Re-Run Verification`), editable AI/template vendor follow-up messages (explicitly approved before sending), document resubmission with workflow re-runs, and immutable Audit Trail history.

---

## Primary Case Study Scenarios Covered

| Scenario | Description | Expected Outcome |
|---|---|---|
| **Scenario 1: Successful Onboarding** | All 3 documents valid, GST/MCA/Bank externally verified, normalized entity names match | **APPROVED** |
| **Scenario 2: Invalid GSTIN** | Valid-looking GSTIN fails Mod-36 checksum or official verification reports non-existent/cancelled | **REJECTED** |
| **Scenario 3: Bank Account Name Mismatch** | Bank proof / verified account-holder name (`XYZ Enterprises`) conflicts with registered business name | **PENDING** (`MANUAL_REVIEW`) |
| **Scenario 4: External Verification Unavailable** | GST or Bank provider times out, returns 5xx, or credentials are unconfigured | **PENDING** (never rejected on outage, never auto-approved) |

---

## REST & SSE API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/vendors/submit` | Submit vendor application + PDFs; starts live 10-stage workflow (pass `?sync=true` for synchronous test execution) |
| `GET` | `/api/vendors` | Paginated applications with `search`, `status`, and `manualReview=true` filters |
| `GET` | `/api/vendors/:id` | Full sanitized vendor profile, 4-layer verification checks, cross-doc matrix, fraud signals, and audit trail |
| `GET` | `/api/vendors/:id/workflow` | Latest 10-stage `WorkflowExecution` |
| `GET` | `/api/vendors/:id/workflows` | Complete verification run history (`Run #1`, `Run #2`, …) |
| `GET` | `/api/vendors/:id/workflow/stream` | Server-Sent Events (SSE) stream of live 10-stage execution updates |
| `POST` | `/api/vendors/:id/resubmit-documents` | Upload updated/missing PDFs and trigger verification re-run |
| `POST` | `/api/vendors/:id/reverify` | Admin-triggered workflow re-run |
| `POST` | `/api/vendors/:id/admin-action` | Admin decision override (`APPROVE`, `REJECT`, `REQUEST_INFO`, `MANUAL_REVIEW`) with audit log |
| `POST` | `/api/vendors/:id/communication/send` | Admin-approved dispatch of follow-up email/message |
| `GET` | `/api/dashboard/stats` | Live MongoDB aggregations + provider availability status |
| `GET` | `/api/system/providers` | Non-secret external verification provider status |
