export interface ConsentText { title: string; who: string; what: readonly string[]; retention: string; rights: string; consent: string; refuse: string }
export interface ConsentView {
  step: 'consent' | 'upload' | 'done' | 'refused' | 'withdrawn'; purpose: 'consent' | 'reupload'; organization: string; firstName: string; consentVersion: string;
  text: { en: ConsentText; bn: ConsentText };
  certificate: { id: string; level: string; issuer: string; issuerBn: string | null; rollNo: string | null; registrationNo: string | null; passingYear: number; result: string | null; documents: number } | null;
  result: { outcome: string; label: { en: string; bn: string } } | null; canWithdraw: boolean; expiresAt: string;
}
