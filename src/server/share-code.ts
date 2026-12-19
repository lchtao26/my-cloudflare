// Codes are a keyed 32-bit Feistel permutation of the ID, written as 6 base62 characters.
// IDs stay below 2^20, so a random code decodes to a valid ID only about 1 time in 4096.
// Changing the keys or alphabet breaks every detail and share link already sent out.
export const SHORT_ID_LIMIT = 2 ** 20;
const SHARE_CODE_KEYS = [0x3c6e, 0xa54f, 0x510e, 0x9b05];
const SHARE_CODE_ALPHABET = "hqAiRYEFKT2xePmzuOfgrw4dBbNscH78S9kI30LQjpaGUJXonCMZ6ly15DtWvV";
const SHARE_CODE = /^[0-9A-Za-z]{6}$/;

function shareCodeRound(half: number, key: number): number {
  let value = Math.imul(half ^ key, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) & 0xffff;
}

export function shareCode(id: number): string {
  let left = id >>> 16;
  let right = id & 0xffff;
  for (const key of SHARE_CODE_KEYS) [left, right] = [right, left ^ shareCodeRound(right, key)];
  let value = left * 0x10000 + right;
  const digits: number[] = [];
  for (let i = 0; i < 6; i++) {
    digits.unshift(value % 62);
    value = Math.floor(value / 62);
  }
  // 2^32 only reaches the first five leading digits; mixing in the rest spreads the first character.
  digits[0] = digits.reduce((sum, digit) => sum + digit, 0) % 62;
  return digits.map(digit => SHARE_CODE_ALPHABET[digit]).join("");
}

export function shareCodeId(code: string): number | null {
  if (!SHARE_CODE.test(code)) return null;
  const digits = Array.from(code, char => SHARE_CODE_ALPHABET.indexOf(char));
  digits[0] = (((digits[0]! - digits.slice(1).reduce((sum, digit) => sum + digit, 0)) % 62) + 62) % 62;
  const value = digits.reduce((total, digit) => total * 62 + digit, 0);
  if (value >= 2 ** 32) return null;
  let left = Math.floor(value / 0x10000);
  let right = value & 0xffff;
  for (const key of [...SHARE_CODE_KEYS].reverse()) [left, right] = [right ^ shareCodeRound(left, key), left];
  const id = left * 0x10000 + right;
  return id > 0 && id < SHORT_ID_LIMIT ? id : null;
}

export function shareUrl(origin: string, code: string): string {
  return new URL(`/s/${code}`, origin).toString();
}
