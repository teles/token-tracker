import { webcrypto } from 'node:crypto';

globalThis.crypto = webcrypto;

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

const keyPair = await crypto.subtle.generateKey(
  {
    name: 'ECDSA',
    namedCurve: 'P-256'
  },
  true,
  ['sign', 'verify']
);

const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);

console.log(`VAPID_PUBLIC_KEY=${toBase64Url(publicRaw)}`);
console.log(`VAPID_PRIVATE_KEY=${privateJwk.d}`);
