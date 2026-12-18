import { FieldCrypto } from './field-crypto';

/** Builds the field-encryption key ring from env. Fails fast on bad keys. */
export function fieldCryptoFromEnv(env: NodeJS.ProcessEnv = process.env): FieldCrypto {
  const id = env.FIELD_ENCRYPTION_KEY_ID, ring = env.FIELD_ENCRYPTION_KEYS, bi = env.BLIND_INDEX_KEY;
  if (!id || !ring || !bi) throw new Error('FIELD_ENCRYPTION_KEY_ID, FIELD_ENCRYPTION_KEYS and BLIND_INDEX_KEY are required');
  return new FieldCrypto(id, ring, Buffer.from(bi, 'base64'));
}

export function requireEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const v = env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

/** AAD binds each ciphertext to its column and tenant. */
export const aad = {
  nid: (orgId: string) => `subjects.nid:${orgId}`,
  dob: (orgId: string) => `subjects.dob:${orgId}`,
  phone: (orgId: string) => `subjects.phone:${orgId}`,
  kycNid: (orgId: string) => `kyc_applications.nid:${orgId}`,
  kycPhone: (orgId: string) => `kyc_applications.phone:${orgId}`,
};
