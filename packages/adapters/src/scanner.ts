import { Socket } from 'node:net';

export interface MalwareScanner {
  scan(body: Buffer): Promise<{ clean: boolean; signature?: string; engine: string }>;
}

/** ClamAV daemon via the INSTREAM protocol. */
export class ClamdScanner implements MalwareScanner {
  constructor(private readonly host: string, private readonly port: number, private readonly timeoutMs = 30_000) {}

  scan(body: Buffer): Promise<{ clean: boolean; signature?: string; engine: string }> {
    return new Promise((resolve, reject) => {
      const sock = new Socket();
      let reply = '';
      sock.setTimeout(this.timeoutMs, () => { sock.destroy(); reject(new Error('ClamAV timeout')); });
      sock.on('error', reject);
      sock.on('data', (d) => { reply += d.toString('utf8'); });
      sock.on('end', () => {
        const r = reply.replace(/\0/g, '').trim(); // "stream: OK" | "stream: Eicar-Signature FOUND"
        if (r.endsWith('OK')) resolve({ clean: true, engine: 'clamav' });
        else if (r.endsWith('FOUND')) resolve({ clean: false, signature: r.replace(/^stream:\s*/, '').replace(/\s*FOUND$/, ''), engine: 'clamav' });
        else reject(new Error(`ClamAV error: ${r.slice(0, 120)}`));
      });
      sock.connect(this.port, this.host, () => {
        sock.write('zINSTREAM\0');
        for (let i = 0; i < body.length; i += 64 * 1024) {
          const chunk = body.subarray(i, i + 64 * 1024);
          const len = Buffer.alloc(4); len.writeUInt32BE(chunk.length);
          sock.write(len); sock.write(chunk);
        }
        sock.write(Buffer.alloc(4)); // zero-length chunk ends the stream
      });
    });
  }
}

/** Development only: detects the EICAR test string. Refused in production. */
export class EicarOnlyScanner implements MalwareScanner {
  async scan(body: Buffer) {
    const found = body.includes(Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE'));
    return found ? { clean: false, signature: 'Eicar-Test-Signature', engine: 'dev-eicar' } : { clean: true, engine: 'dev-eicar' };
  }
}

export function scannerFromEnv(env: NodeJS.ProcessEnv = process.env): MalwareScanner {
  if ((env.MALWARE_SCANNER ?? 'clamav') === 'dev-eicar') {
    if (env.NODE_ENV === 'production') throw new Error('MALWARE_SCANNER=dev-eicar is not allowed in production');
    return new EicarOnlyScanner();
  }
  return new ClamdScanner(env.CLAMAV_HOST ?? 'localhost', Number(env.CLAMAV_PORT ?? 3310));
}
