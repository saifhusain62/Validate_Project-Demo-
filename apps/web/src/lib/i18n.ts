export type Lang = 'en' | 'bn';

export const dict = {
  en: {
    dashboard: 'Dashboard', kyc: 'New Customers', police: 'Police Verification', cases: 'Case Queue', batch: 'Batches', employees: 'Employees',
    reports: 'Reports', qr: 'QR Verification', audit: 'Audit Logs', billing: 'Billing & Usage',
    organization: 'Organization', settings: 'Settings', analyst: 'Analyst Console', issuers: 'Issuer Requests',
    welcome: 'Welcome back', subtitle: "Here's what's happening with your verification platform today.",
    totalCases: 'Total Cases', verified: 'Verified', flagged: 'Flagged', pending: 'In Progress', rejected: 'Rejected', notGenuine: 'Not Genuine', unable: 'Unable to Verify', refusedLbl: 'Refused / withdrawn',
    overview: 'Verification Overview', trend: 'Processing Trend', activities: 'Recent Activities',
    topOrgs: 'Top Organizations', security: 'Security & Compliance', viewAll: 'View All',
    successRate: 'Verified rate', thisMonth: 'This Month', last30: 'Last 30 Days', total: 'Total',
    search: 'Search employees, certificates, or case IDs…', systemStatus: 'System Status', online: 'All Systems Online',
    lastUpdated: 'Last Updated', allChecks: 'All Security Checks Passed',
    secBody: 'Encryption, 2FA and audit controls are active for this environment.',
    humanNote: 'Final outcomes only. Not genuine needs two analysts; AI scores only route cases to review.',
    aiTitle: 'AI-Assisted Verification', aiSub: 'Risk indicators, human decisions.',
    aiBody: 'AI highlights possible tampering for analysts. Final outcomes always need issuer evidence and four-eyes approval.',
    learnMore: 'Learn More', demo: 'Demo data', comingSoon: 'This module is scheduled for', signOut: 'Sign out', platform: 'Platform overview', yourOrg: 'Your organisation',
  },
  bn: {
    dashboard: 'ড্যাশবোর্ড', kyc: 'নতুন গ্রাহক', police: 'পুলিশ ভেরিফিকেশন', cases: 'কেস কিউ', batch: 'ব্যাচ', employees: 'কর্মী',
    reports: 'রিপোর্ট', qr: 'QR যাচাই', audit: 'অডিট লগ', billing: 'বিলিং ও ব্যবহার',
    organization: 'প্রতিষ্ঠান', settings: 'সেটিংস', analyst: 'অ্যানালিস্ট কনসোল', issuers: 'ইস্যুয়ার অনুরোধ',
    welcome: 'স্বাগতম', subtitle: 'আজ আপনার যাচাই প্ল্যাটফর্মে যা ঘটছে।',
    totalCases: 'মোট কেস', verified: 'যাচাইকৃত', flagged: 'ফ্ল্যাগড', pending: 'প্রক্রিয়াধীন', rejected: 'বাতিল', notGenuine: 'জাল প্রমাণিত', unable: 'যাচাই করা যায়নি', refusedLbl: 'অসম্মতি / প্রত্যাহার',
    overview: 'যাচাই সংক্ষেপ', trend: 'প্রসেসিং ট্রেন্ড', activities: 'সাম্প্রতিক কার্যক্রম',
    topOrgs: 'শীর্ষ প্রতিষ্ঠান', security: 'নিরাপত্তা ও কমপ্লায়েন্স', viewAll: 'সব দেখুন',
    successRate: 'যাচাইকৃতের হার', thisMonth: 'এই মাস', last30: 'গত ৩০ দিন', total: 'মোট',
    search: 'কর্মী, সার্টিফিকেট বা কেস আইডি খুঁজুন…', systemStatus: 'সিস্টেম স্ট্যাটাস', online: 'সব সিস্টেম সচল',
    lastUpdated: 'সর্বশেষ আপডেট', allChecks: 'সব নিরাপত্তা চেক সফল',
    secBody: 'এই পরিবেশে এনক্রিপশন, 2FA ও অডিট কন্ট্রোল সক্রিয়।',
    humanNote: 'শুধু চূড়ান্ত ফলাফল। জাল প্রমাণে দুইজন অ্যানালিস্ট লাগে; AI স্কোর শুধু রিভিউতে পাঠায়।',
    aiTitle: 'AI-সহায়িত যাচাই', aiSub: 'ঝুঁকির ইঙ্গিত, মানুষের সিদ্ধান্ত।',
    aiBody: 'AI সম্ভাব্য জালিয়াতি চিহ্নিত করে। চূড়ান্ত ফলাফলে ইস্যুয়ারের প্রমাণ ও দ্বৈত অনুমোদন লাগে।',
    learnMore: 'আরও জানুন', demo: 'ডেমো ডেটা', comingSoon: 'এই মডিউলটি নির্ধারিত আছে', signOut: 'সাইন আউট', platform: 'প্ল্যাটফর্ম সারসংক্ষেপ', yourOrg: 'আপনার প্রতিষ্ঠান',
  },
} as const;
export type DictKey = keyof (typeof dict)['en'];
