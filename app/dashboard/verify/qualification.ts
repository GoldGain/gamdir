// Provider names identify issuers; listing them does not imply endorsement.
export const OTHER_PROVIDER = "Other (Publicly Verifiable Academy)";
export const PROVIDERS = [
  "Certalyx", "DeeLab Academy", "Annotation Academy", "Softechub Academy", "Trainingcred", "Data Annotation Jobs",
  "AWS Training", "Microsoft Learn", "Google Cloud Skills", "IBM Skills", "NVIDIA Deep Learning Institute", "Oracle University", "Salesforce Trailhead", "Databricks Academy",
  "DataCamp", "SAS Training", "CompTIA", "ISACA", "Coursera", "DeepLearning.AI", "edX", "Udacity", "Dataquest",
  "Stanford Online", "MIT Professional Education", "Harvard Online", "PMI", "ARTiBA", "Stackron Academy", "Google AI Professional Certificate",
  OTHER_PROVIDER,
] as const;
export const LEGAL_DISCLAIMER = "Gamdir is an independent task network. We do not guarantee employment. Recognition of a certificate is subject to internal quality assessment and client demand. Certificates must be independently verifiable.";
export const QUALIFICATION_BUCKET = "gamdir-qualification-documents";
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 2 * MAX_DOCUMENT_BYTES + 64 * 1024;

export type DocumentType = { extension: "pdf" | "png" | "jpg" | "webp"; mime: string };
export function documentType(bytes: Uint8Array, resume: boolean): DocumentType | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return { extension: "pdf", mime: "application/pdf" };
  if (resume) return null;
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { extension: "png", mime: "image/png" };
  if (starts(0xff, 0xd8, 0xff)) return { extension: "jpg", mime: "image/jpeg" };
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return { extension: "webp", mime: "image/webp" };
  return null;
}
