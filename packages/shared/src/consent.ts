/**
 * Versioned consent text (build plan M3). The exact version shown is stored
 * with the consent. Legal wording must be approved by a Bangladeshi lawyer
 * before real data (launch checklist).
 */
export const CONSENT_TEXT = {
  v1: {
    en: {
      title: 'Certificate verification consent',
      who: (org: string) => `${org} has asked Validate (operated by Relyn) to verify the educational certificate you provided as an employee.`,
      what: [
        'Your name, date of birth and National ID will be checked with a licensed identity provider.',
        'Your certificate image will be checked for signs of editing, and details may be confirmed with the board or university that issued it.',
        'The result goes only to your employer. It is never made public or shared with other employers.',
      ],
      retention: 'Certificate files are deleted 12 months after the result. The audit record of the check is kept for 5 years.',
      rights: 'You may refuse now, or withdraw later using this link. Withdrawing stops all further processing.',
      consent: 'I consent', refuse: 'I do not consent',
    },
    bn: {
      title: 'সার্টিফিকেট যাচাইয়ের সম্মতি',
      who: (org: string) => `${org} আপনার প্রদত্ত শিক্ষাগত সার্টিফিকেট যাচাই করার জন্য Validate (Relyn পরিচালিত)-কে অনুরোধ করেছে।`,
      what: [
        'আপনার নাম, জন্মতারিখ ও জাতীয় পরিচয়পত্র একটি লাইসেন্সপ্রাপ্ত পরিচয় যাচাই প্রতিষ্ঠানের মাধ্যমে মিলিয়ে দেখা হবে।',
        'আপনার সার্টিফিকেটের ছবিতে সম্পাদনার চিহ্ন আছে কি না দেখা হবে, এবং প্রয়োজনে ইস্যুকারী বোর্ড বা বিশ্ববিদ্যালয়ের কাছ থেকে তথ্য নিশ্চিত করা হবে।',
        'ফলাফল শুধু আপনার নিয়োগকর্তাকে জানানো হবে। এটি কখনো প্রকাশ করা হবে না বা অন্য কোনো নিয়োগকর্তার সাথে শেয়ার করা হবে না।',
      ],
      retention: 'ফলাফলের ১২ মাস পর সার্টিফিকেট ফাইল মুছে ফেলা হয়। যাচাইয়ের অডিট রেকর্ড ৫ বছর সংরক্ষণ করা হয়।',
      rights: 'আপনি এখন অসম্মতি জানাতে পারেন, অথবা পরে এই লিংক দিয়ে সম্মতি প্রত্যাহার করতে পারেন। প্রত্যাহার করলে সব প্রক্রিয়া বন্ধ হয়ে যায়।',
      consent: 'আমি সম্মতি দিচ্ছি', refuse: 'আমি সম্মতি দিচ্ছি না',
    },
  },
} as const;
export const CURRENT_CONSENT_VERSION = 'v1' as const;

export const OUTCOME_LABELS: Record<string, { en: string; bn: string }> = {
  verified: { en: 'Verified', bn: 'যাচাইকৃত' },
  not_genuine: { en: 'Not genuine', bn: 'জাল প্রমাণিত' },
  unable_to_verify: { en: 'Unable to verify', bn: 'যাচাই করা যায়নি' },
  consent_refused: { en: 'Consent refused', bn: 'সম্মতি দেয়নি' },
  withdrawn: { en: 'Consent withdrawn', bn: 'সম্মতি প্রত্যাহার' },
};
