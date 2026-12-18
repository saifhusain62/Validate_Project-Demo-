# New-customer (KYC) test set

Six **sample** ID cards (front + back) made for testing Validate — clearly marked
"SAMPLE IDENTITY CARD · not a government document", with fictional people.
`what-to-type.csv` lists what to type in the form for each card and what the system should say.

1. Sign in as `accountant@padma.example` (password `Validate#Dev2026`) → New customers.
2. Fill in name, NID number, phone and address from `what-to-type.csv` → Save.
3. Upload `K-0X-front.jpg` and `K-0X-back.jpg` → Upload & verify (≈1 minute with qwen3-vl on a Mac).
4. K-01 and K-02 should PASS; K-03 (name), K-04 (NID), K-05 (address) and K-06 (one NID digit) should be FRAUD.
5. On a passed one click "Pass to police verification", then sign in as `police@validate.local`
   → Police verification → open it, look at the details and the NID preview → Verified / Rejected with a note.
