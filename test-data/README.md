# Validate — test data

All people, NIDs, phone numbers and certificates here are **fictional** (made up for testing).
The boards and universities are **real names** that exist in Validate's issuer directory.
Password for every demo account: `Validate#Dev2026`.

## Test 1 — Mixed staff list (validation test)
File: `1-staff-list-mixed.csv` → sign in as `hr@padma.example` → Batches → Create batch → Validate file.

Expected: **23 rows · 12 imported · 11 rejected · 3 imported with warnings**

| Row | Employee | What it tests | Expected |
|---|---|---|---|
| 2 | M-101 Rahim | Everything correct (Dhaka Board) | imported |
| 3 | M-102 Fatema | Full board name (Rajshahi) | imported |
| 4 | M-103 Karim | NID ends 1111 → mock NID check returns another name | imported; later **name mismatch** flag |
| 5 | M-104 Sumon | NID ends 0000 → mock NID check finds no record | imported; later **identity not matched** |
| 6 | M-105 Nusrat | Date as DD/MM/YYYY, mobile with +88, 13-digit NID | imported (auto-corrected) |
| 7 | M-106 Tanvir | Mobile with dashes, bad email | imported, **warning**: email ignored |
| 8 | M-107 Shirin | 17-digit NID, National University | imported |
| 9 | M-108 Mahmudul | Professional (ICAB) | imported |
| 10 | M-109 Rokeya | Typo "Dhaka Univercity" | imported, **warning**: did you mean University of Dhaka? |
| 11 | M-110 Jahid | Issuer not in directory | imported, **warning**: analyst will match it |
| 12 | M-111 Sadia | BRAC University | imported |
| 13 | M-112 Arif | Short name "IBB" (alias) | imported |
| 14 | M-113 | NID only 5 digits | **error** |
| 15 | M-114 | Mobile starts 012 | **error** |
| 16 | M-115 | Passing year 2031 | **error** |
| 17 | M-116 | Level "PhD" (not allowed) | **error** |
| 18 | M-117 | Name empty | **error** |
| 19 | M-118 | Born in 2035 | **error** |
| 20–21 | M-119 ×2 | Same employee ID twice | **error** on both |
| 22–23 | M-121, M-122 | Same NID twice | **error** on both |
| 24 | M-123 | Date "1990/13/45" | **error** |

Then **Submit batch** → 12 consent links appear in the `pnpm dev` terminal (search `mock-sms`).
Open each link, give consent, and upload that person's file from `employee-uploads/` (file name starts with the employee ID).
Try **refusing** consent for one person (e.g. M-110 Jahid) to test the refused path.

## Test 2 — Clean Excel list + scans ZIP
Files: `2-staff-list-clean.xlsx`, then `2-scans-for-clean-list.zip` (step "2. Scans (optional)").

Expected for the list: **10 rows · 10 imported · 0 errors**
Expected for the ZIP: **7 scans attached, 1 not matched, 1 rejected**

| Scan file | What it tests | Expected |
|---|---|---|
| E-1001.jpg, E-1002.png, E-1004.jpg | Normal scans (JPG / PNG) | attached |
| E-1003.pdf | PDF certificate | attached |
| E-1005.jpg | Small, blurry phone photo | attached (check how the AI/analyst view treats it) |
| E-1006.png + E-1007.png | **Exactly the same file** for two people | attached; analyst sees a **duplicate document** flag |
| E-1008.jpg | Text file pretending to be a JPG | **rejected** |
| X-9999.png | Name matches no employee | **not matched** |
| (none) E-1009, E-1010 | No scan in the ZIP | they upload through their consent link — use `employee-uploads/E-1009-habibur.jpg` and `E-1010-nasrin.pdf` |

Submit the batch → employees who already have a scan only need to give consent.

## After upload — analyst checks
Sign in as `analyst.one@validate.local` → Cases (wait 10–30 s after uploads, then refresh).
- Karim (M-103) → name mismatch, Sumon (M-104) → no NID match, E-1006/E-1007 → duplicate flag.
- Clean cases go to **Issuer pending** → record the issuer reply → propose an outcome.
- Approve with **analyst.two@validate.local** (the same analyst cannot approve their own proposal).
