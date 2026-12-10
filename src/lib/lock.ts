/*
 * Face ID / fingerprint lock using WebAuthn with the device's platform authenticator.
 * This is a local screen lock: success of a user-verified assertion unlocks the UI.
 */
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const challenge = () => crypto.getRandomValues(new Uint8Array(32))

export async function biometricAvailable() {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch {
    return false
  }
}

export async function enroll(): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: challenge(),
      rp: { name: 'Butter Scan', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Butter Scan', displayName: 'Butter Scan' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new Error('Annulé')
  return b64(cred.rawId)
}

export async function verify(credentialId: string): Promise<boolean> {
  try {
    const a = await navigator.credentials.get({
      publicKey: {
        challenge: challenge(),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: unb64(credentialId), transports: ['internal', 'hybrid'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })
    return !!a
  } catch {
    return false
  }
}
