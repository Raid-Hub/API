import { randomBytes } from "crypto"

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/** 26-character sortable ids: 48 bits of millisecond time then 80 bits of randomness. */
export class Ulid {
    static generate(now: number = Date.now(), random: Uint8Array = randomBytes(10)): string {
        let time = ""
        for (let remaining = now, i = 0; i < 10; i++) {
            time = CROCKFORD[remaining % 32] + time
            remaining = Math.floor(remaining / 32)
        }

        let bits = 0n
        for (const byte of random) bits = (bits << 8n) | BigInt(byte)
        let entropy = ""
        for (let i = 0; i < 16; i++) {
            entropy = CROCKFORD[Number(bits & 31n)] + entropy
            bits >>= 5n
        }
        return time + entropy
    }
}
