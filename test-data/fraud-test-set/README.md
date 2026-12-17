# Fraud test set (20 certificates)

Synthetic test data for Validate: a **fictional** board ("Board of Intermediate and Secondary Education, Padma")
and **fictional** people. 10 certificates are clean originals, 10 are forged in 10 different ways.
`answer-key.csv` says which is which — check it against what Validate decides.

## How to test
1. Sign in as `hr@padma.example` (password `Validate#Dev2026`) → Batches → Create batch.
2. Step 1: choose `staff-list.csv` (it validates by itself; the issuer warning is expected — the board is fictional).
3. Step 2: choose `scans.zip` → "20 scans attached".
4. Step 3: keep "We already hold every employee's signed consent" ticked → Submit batch.
5. The AI reads one certificate at a time (~30 s each on a Mac, ~10 minutes for all 20). Refresh the batch page:
   the cards show Genuine / Fraud / Needs review, and the list shows the AI's reason for each person.

## The 10 forgeries
| ID | What was done |
|---|---|
| F-01 | GPA changed to 5.00 on a white patch in a different font |
| F-02 | Holder name replaced in a different, bolder font |
| F-03 | Exam year changed on a blurred patch; publication date still shows the old year |
| F-04 | Staff list claims GPA 5.00, certificate shows 3.25 |
| F-05 | Someone else's certificate (different name) |
| F-06 | No seal and no signature |
| F-07 | Byte-identical copy of G-03's scan (duplicate document) |
| F-08 | Roll number differs from the staff list |
| F-09 | Diploma-mill certificate from an unrecognised "Global Online University" |
| F-10 | Cut-and-paste collage: name and GPA strips pasted at an angle |

Single image check without a batch (dev only):
`http://localhost:4000/v1/dev/ai-test?file=fraud-test-set/scans/F-01.jpg`
