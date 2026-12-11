import { describe, expect, it } from 'vitest';
import { normalizeName, nameSimilarity } from '../names';
import { riskBand } from '../risk';

describe('name normalization', () => {
  it('handles titles and transliteration variants', () => {
    expect(normalizeName('Md. Muhammad Rahaman')).toBe('mohammad rahman');
    expect(nameSimilarity('Dr. Rahman Ahmed', 'Ahmed Rahman')).toBe(1);
  });
  it('strips Bangla honorifics', () => {
    expect(normalizeName('মোঃ রহিম উদ্দিন')).toBe('রহিম উদ্দিন');
  });
  it('different names score low', () => {
    expect(nameSimilarity('Karim Hossain', 'Nusrat Jahan')).toBe(0);
  });
});

describe('risk band', () => {
  it('bands scores', () => {
    expect(riskBand(10)).toBe('LOW');
    expect(riskBand(55)).toBe('REVIEW');
    expect(riskBand(90)).toBe('HIGH');
  });
});

import { matchIssuer } from '../issuers';
describe('issuer fuzzy matching', () => {
  const issuers = [
    { id: '1', nameEn: 'Board of Intermediate and Secondary Education, Dhaka', aliases: ['Dhaka Board', 'BISE Dhaka'] },
    { id: '2', nameEn: 'Board of Intermediate and Secondary Education, Rajshahi', aliases: ['Rajshahi Board'] },
    { id: '3', nameEn: 'University of Dhaka', aliases: ['DU', 'Dhaka University'] },
  ];
  it('matches aliases exactly', () => expect(matchIssuer('dhaka board', issuers)).toMatchObject({ kind: 'matched', issuerId: '1' }));
  it('suggests for typos', () => expect(matchIssuer('Dhaka Bord', issuers)).toMatchObject({ issuerId: '1' }));
  it('matches full names regardless of punctuation', () => expect(matchIssuer('University of Dhaka.', issuers)).toMatchObject({ kind: 'matched', issuerId: '3' }));
  it('flags unknown institutions', () => expect(matchIssuer('Harvard Institute of Fake', issuers).kind).not.toBe('matched'));
});
