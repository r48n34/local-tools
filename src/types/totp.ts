export type TotpAlgorithm = "SHA-1" | "SHA-256" | "SHA-512";

export type TotpDigits = 6 | 8;

export type TotpOptions = {
    algorithm?: TotpAlgorithm;
    digits?: TotpDigits;
    period?: number;
};

export type ParsedOtpAuthUri = {
    secret: string;
    issuer: string;
    account: string;
    algorithm: TotpAlgorithm;
    digits: TotpDigits;
    period: number;
};

export type TotpWindowCodes = {
    previous: string;
    current: string;
    next: string;
    counter: number;
    period: number;
    remainingSeconds: number;
};

export type TotpVerificationResult = {
    status: "empty" | "match" | "mismatch";
    stepOffset: -1 | 0 | 1 | null;
};
