import { BadGatewayException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Role } from '@validate/shared';
import { loadConfig } from '../common/config';

/**
 * Creates and disables identity-provider accounts through Keycloak's admin REST
 * API, using a service account limited to manage-users / view-users.
 * Invited users get a one-time temporary password and must set a new password
 * AND configure two-factor before they can reach any page (M1).
 */
@Injectable()
export class KeycloakAdminService {
  private readonly cfg = loadConfig().keycloak;
  private readonly requireMfa = loadConfig().auth.requireMfa;
  private readonly auth = loadConfig().auth;
  private readonly logger = new Logger('KeycloakAdmin');
  private token: { value: string; exp: number } | null = null;

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 10_000) return this.token.value;
    const res = await fetch(`${this.cfg.url}/realms/${this.cfg.realm}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new BadGatewayException('Identity provider unavailable');
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, exp: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  private async call(path: string, init: RequestInit = {}) {
    const res = await fetch(`${this.cfg.url}/admin/realms/${this.cfg.realm}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 409) throw new ConflictException('A user with this email already exists');
    if (!res.ok) { this.logger.error(`Keycloak ${init.method ?? 'GET'} ${path.split('/')[1]} → ${res.status}`); throw new BadGatewayException('Identity provider error'); }
    return res;
  }

  /** Returns the new auth user id and a one-time temporary password (shown once, never stored). */
  async inviteUser(input: { email: string; firstName: string; lastName: string; role: Role; orgId: string | null }) {
    if (this.auth.mode === 'dev') {
      // Local dev sign-in (AUTH_MODE=dev): no Keycloak account; the user signs in with the shared dev password.
      return { authUserId: randomUUID(), tempPassword: this.auth.devPassword };
    }
    const tempPassword = `${randomBytes(9).toString('base64url')}#A1a`;
    const role = await (await this.call(`/roles/${input.role}`)).json(); // fail before creating anything
    const res = await this.call('/users', {
      method: 'POST',
      body: JSON.stringify({
        username: input.email, email: input.email, emailVerified: true, enabled: true,
        firstName: input.firstName, lastName: input.lastName,
        attributes: input.orgId ? { org_id: [input.orgId] } : {},
        requiredActions: this.requireMfa ? ['UPDATE_PASSWORD', 'CONFIGURE_TOTP'] : ['UPDATE_PASSWORD'],
        credentials: [{ type: 'password', value: tempPassword, temporary: true }],
      }),
    });
    const id = res.headers.get('location')?.split('/').pop();
    if (!id) throw new BadGatewayException('Identity provider error');
    try {
      await this.call(`/users/${id}/role-mappings/realm`, { method: 'POST', body: JSON.stringify([role]) });
    } catch (e) {
      await this.call(`/users/${id}`, { method: 'DELETE' }).catch(() => undefined); // no half-created accounts
      throw e;
    }
    return { authUserId: id, tempPassword };
  }

  /** Disables the account and ends all its sessions. The API also rejects it on the next request. */
  async disableUser(authUserId: string) {
    if (this.auth.mode === 'dev') return; // the API already refuses deactivated users on every request
    await this.call(`/users/${authUserId}`, { method: 'PUT', body: JSON.stringify({ enabled: false }) });
    await this.call(`/users/${authUserId}/logout`, { method: 'POST' });
  }
}
