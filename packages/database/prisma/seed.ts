// Development / staging seed. Fictional customer + dev accounts only; the issuer
// directory lists real institutions (public information) for matching.
import { createPrismaClient } from '../src/client';
import type { IssuerType, IssuerChannel } from '@prisma/client';

const prisma = createPrismaClient(process.env.DATABASE_MIGRATION_URL);

export const DEMO_ORG_ID = '11111111-1111-4111-8111-111111111111';

const boards: Array<[string, string, string[]]> = [
  ['Dhaka', 'ঢাকা', ['Dhaka Board', 'BISE Dhaka', 'Dhaka Education Board']],
  ['Rajshahi', 'রাজশাহী', ['Rajshahi Board', 'BISE Rajshahi']],
  ['Cumilla', 'কুমিল্লা', ['Cumilla Board', 'Comilla Board', 'BISE Comilla', 'BISE Cumilla']],
  ['Jashore', 'যশোর', ['Jashore Board', 'Jessore Board', 'BISE Jessore']],
  ['Chattogram', 'চট্টগ্রাম', ['Chattogram Board', 'Chittagong Board', 'BISE Chittagong']],
  ['Barishal', 'বরিশাল', ['Barishal Board', 'Barisal Board', 'BISE Barisal']],
  ['Sylhet', 'সিলেট', ['Sylhet Board', 'BISE Sylhet']],
  ['Dinajpur', 'দিনাজপুর', ['Dinajpur Board', 'BISE Dinajpur']],
  ['Mymensingh', 'ময়মনসিংহ', ['Mymensingh Board', 'BISE Mymensingh']],
];

const pub = (nameEn: string, aliases: string[] = [], fee = 500, days = 21): Seed => ({ nameEn, aliases, type: 'public_university', channel: 'letter', feeBdt: fee, avgResponseDays: days });
const pvt = (nameEn: string, aliases: string[] = [], fee = 1000, days = 14): Seed => ({ nameEn, aliases, type: 'private_university', channel: 'email', feeBdt: fee, avgResponseDays: days });
type Seed = { nameEn: string; nameBn?: string; aliases: string[]; type: IssuerType; channel: IssuerChannel; feeBdt: number; avgResponseDays: number };

const issuers: Seed[] = [
  ...boards.map(([city, bn, aliases]): Seed => ({ nameEn: `Board of Intermediate and Secondary Education, ${city}`, nameBn: `মাধ্যমিক ও উচ্চ মাধ্যমিক শিক্ষা বোর্ড, ${bn}`, aliases, type: 'education_board', channel: 'eapostille', feeBdt: 0, avgResponseDays: 7 })),
  { nameEn: 'Bangladesh Madrasah Education Board', aliases: ['Madrasah Board', 'BMEB'], type: 'education_board', channel: 'letter', feeBdt: 0, avgResponseDays: 14 },
  { nameEn: 'Bangladesh Technical Education Board', aliases: ['Technical Board', 'BTEB'], type: 'education_board', channel: 'letter', feeBdt: 0, avgResponseDays: 14 },
  // Public universities
  pub('National University', ['NU', 'National University Gazipur'], 300, 14),
  pub('University of Dhaka', ['DU', 'Dhaka University']),
  pub('University of Rajshahi', ['RU', 'Rajshahi University']),
  pub('University of Chittagong', ['CU', 'Chittagong University', 'University of Chattogram']),
  pub('Jahangirnagar University', ['JU']),
  pub('Bangladesh University of Engineering and Technology', ['BUET']),
  pub('Bangladesh Agricultural University', ['BAU']),
  pub('Khulna University', ['KU']),
  pub('Shahjalal University of Science and Technology', ['SUST']),
  pub('Jagannath University', ['JnU']),
  pub('Islamic University, Kushtia', ['IU', 'Islamic University']),
  pub('Bangladesh Open University', ['BOU']),
  pub('Comilla University', ['CoU', 'Cumilla University']),
  pub('Begum Rokeya University', ['BRUR']),
  pub('Jatiya Kabi Kazi Nazrul Islam University', ['JKKNIU']),
  pub('Mawlana Bhashani Science and Technology University', ['MBSTU']),
  pub('Hajee Mohammad Danesh Science and Technology University', ['HSTU']),
  pub('Patuakhali Science and Technology University', ['PSTU']),
  pub('Noakhali Science and Technology University', ['NSTU']),
  pub('Jashore University of Science and Technology', ['JUST']),
  pub('Rajshahi University of Engineering and Technology', ['RUET']),
  pub('Chittagong University of Engineering and Technology', ['CUET']),
  pub('Khulna University of Engineering and Technology', ['KUET']),
  pub('Dhaka University of Engineering and Technology', ['DUET']),
  pub('Sher-e-Bangla Agricultural University', ['SAU']),
  pub('Bangabandhu Sheikh Mujibur Rahman Agricultural University', ['BSMRAU']),
  pub('University of Barishal', ['BU', 'Barishal University']),
  pub('Bangladesh University of Professionals', ['BUP']),
  pub('Bangladesh University of Textiles', ['BUTEX']),
  pub('Military Institute of Science and Technology', ['MIST']),
  pub('Sylhet Agricultural University', ['SAU Sylhet']),
  pub('Chattogram Veterinary and Animal Sciences University', ['CVASU']),
  // Private universities
  pvt('North South University', ['NSU']),
  pvt('BRAC University', ['BracU', 'BRACU']),
  pvt('Independent University, Bangladesh', ['IUB']),
  pvt('East West University', ['EWU']),
  pvt('American International University-Bangladesh', ['AIUB']),
  pvt('United International University', ['UIU']),
  pvt('Ahsanullah University of Science and Technology', ['AUST']),
  pvt('Daffodil International University', ['DIU']),
  pvt('University of Liberal Arts Bangladesh', ['ULAB']),
  pvt('Stamford University Bangladesh', ['Stamford University']),
  pvt('Southeast University', ['SEU']),
  pvt('Bangladesh University of Business and Technology', ['BUBT']),
  pvt('University of Asia Pacific', ['UAP']),
  pvt('Eastern University', ['EU']),
  pvt('Green University of Bangladesh', ['GUB']),
  pvt('State University of Bangladesh', ['SUB']),
  pvt('Uttara University', ['UU']),
  pvt('Asian University of Bangladesh', ['AUB']),
  pvt('Manarat International University', ['MIU']),
  pvt('International Islamic University Chittagong', ['IIUC']),
  pvt('Premier University', ['Premier University Chittagong']),
  pvt('Prime University', []),
  pvt('World University of Bangladesh', ['WUB']),
  pvt('Northern University Bangladesh', ['NUB']),
  pvt('Leading University', []),
  { nameEn: 'Institute of Chartered Accountants of Bangladesh', aliases: ['ICAB', 'CA'], type: 'professional_body', channel: 'email', feeBdt: 500, avgResponseDays: 10 },
  { nameEn: 'Institute of Bankers, Bangladesh', aliases: ['IBB', 'JAIBB', 'DAIBB'], type: 'professional_body', channel: 'email', feeBdt: 0, avgResponseDays: 10 },
];

/** DEV ONLY — must match the users in infra/keycloak/validate-realm.json */
const devUsers = [
  { authUserId: '00000000-0000-4000-8000-000000000001', email: 'relyn.admin@validate.local', name: 'Relyn Admin', role: 'RELYN_ADMIN', orgId: null },
  { authUserId: '00000000-0000-4000-8000-000000000002', email: 'analyst.one@validate.local', name: 'Nusrat Analyst', role: 'ANALYST', orgId: null },
  { authUserId: '00000000-0000-4000-8000-000000000003', email: 'analyst.two@validate.local', name: 'Tanvir Analyst', role: 'ANALYST', orgId: null },
  { authUserId: '00000000-0000-4000-8000-000000000011', email: 'orgadmin@padma.example', name: 'Farhana Rahman', role: 'ORG_ADMIN', orgId: DEMO_ORG_ID },
  { authUserId: '00000000-0000-4000-8000-000000000012', email: 'hr@padma.example', name: 'Sabbir Hossain', role: 'HR_OPERATOR', orgId: DEMO_ORG_ID },
  { authUserId: '00000000-0000-4000-8000-000000000013', email: 'auditor@padma.example', name: 'Mahmud Karim', role: 'AUDITOR', orgId: DEMO_ORG_ID },
  { authUserId: '00000000-0000-4000-8000-000000000014', email: 'accountant@padma.example', name: 'Rafiq Accountant', role: 'ACCOUNTANT', orgId: DEMO_ORG_ID },
  { authUserId: '00000000-0000-4000-8000-000000000021', email: 'police@validate.local', name: 'SI Kamal (Police)', role: 'POLICE', orgId: null },
] as const;

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('The dev seed must not run in production');
  for (const i of issuers) await prisma.issuer.upsert({ where: { nameEn: i.nameEn }, update: { aliases: i.aliases }, create: i });
  await prisma.organization.upsert({ where: { id: DEMO_ORG_ID }, update: {}, create: { id: DEMO_ORG_ID, name: 'Padma Demo Bank (fictional)', type: 'bank', pricePerCheckBdt: 350 } });
  for (const u of devUsers) {
    await prisma.user.upsert({ where: { authUserId: u.authUserId }, update: {}, create: { ...u, status: 'active' } });
  }
  console.log(`Seeded ${issuers.length} issuers, the demo organisation and ${devUsers.length} dev users.`);
}

main().finally(() => prisma.$disconnect());
