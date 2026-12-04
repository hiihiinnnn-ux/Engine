import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const ingressAddressHeader = "x-alsaf-ingress-address";
export const ingressSignatureHeader = "x-alsaf-ingress-signature";

export function signClientAddress(address: string, secret: string) {
  return createHmac("sha256", secret)
    .update("alsaf-public-ingress:" + address)
    .digest("base64url");
}

export function verifiedClientAddress(headers: Headers, secret: string) {
  const address = headers.get(ingressAddressHeader);
  const signature = headers.get(ingressSignatureHeader);
  if (
    !address ||
    !isIP(address) ||
    !signature ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature)
  )
    return undefined;
  const expected = signClientAddress(address, secret);
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
    return address;
}
