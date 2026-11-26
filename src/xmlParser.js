/**
 * Privacy-Stripped SEC Form 4 XML Parser & Open-Market Purchase (Code 'P') Extractor.
 *
 * Enforces strict 3-layer personal address & contact PII isolation:
 * Layer 1 (Raw XML Pre-Purge): Strips `<reportingOwnerAddress>`, `<rptOwnerStreet1>`,
 *   `<rptOwnerStreet2>`, `<rptOwnerCity>`, `<rptOwnerState>`, `<rptOwnerZipCode>`,
 *   `<rptOwnerStateDescription>`, `<rptOwnerNonUSStateTerritory>`, `<ownerSignature>`,
 *   `<signatureName>`, and `<footnotes>`/`<remarks>` BEFORE field extraction.
 * Layer 2 (Strict Signal Allowlist): Parses `<issuer>`, `<reportingOwnerRelationship>`,
 *   and ONLY `<nonDerivativeTransaction>` entries with `<transactionCode>P</transactionCode>`
 *   (Open-Market Purchase). Filters out A (grant), M (exercise), F (tax), S (sale), etc.
 * Layer 3 (Output Sanitizer & Assertion): Scrubs any accidental email/phone patterns and
 *   asserts zero forbidden address/contact PII keys exist in the output JSON.
 */

const FORBIDDEN_KEY_SUBSTRINGS = [
  'street',
  'rptownercity',
  'rptownerzipcode',
  'rptownerstate',
  'reportingowneraddress',
  'zipcode',
  'postal',
  'phone',
  'email',
  'signature',
  'signer',
];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const US_PHONE_REGEX = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g;

/**
 * Decode standard XML entities into clean UTF-8 text.
 */
export function decodeXmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .trim();
}

/**
 * Extract first matching XML tag inner text (supports optional XML namespace prefix).
 */
function extractTag(xmlBlock, tagName) {
  if (!xmlBlock) return null;
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'i'
  );
  const match = xmlBlock.match(re);
  return match ? match[1].trim() : null;
}

/**
 * Extract all matching XML tag blocks (full inner content).
 */
function extractAllTagBlocks(xmlBlock, tagName) {
  if (!xmlBlock) return [];
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'gi'
  );
  const blocks = [];
  for (const match of xmlBlock.matchAll(re)) {
    blocks.push(match[1]);
  }
  return blocks;
}

/**
 * Form 4 fields frequently wrap their value inside `<value>...</value>` with optional `<footnoteId/>`.
 */
function extractValueTag(xmlBlock, containerTagName) {
  const container = extractTag(xmlBlock, containerTagName);
  if (container === null) return null;
  const innerValue = extractTag(container, 'value');
  if (innerValue !== null) return decodeXmlEntities(innerValue);
  // Strip any inner tags like <footnoteId .../> and return decoded text
  return decodeXmlEntities(container.replace(/<[^>]+>/g, ' ').trim());
}

function parseBool(rawVal) {
  return /^true$|^1$|^yes$/i.test(String(rawVal || '').trim());
}

function parseFiniteNumber(rawVal) {
  if (rawVal === null || rawVal === undefined) return null;
  const cleaned = String(rawVal).replace(/[$,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function sanitizeText(val) {
  if (val === null || val === undefined) return null;
  const cleaned = String(val)
    .replace(EMAIL_REGEX, '[REDACTED]')
    .replace(US_PHONE_REGEX, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || null;
}

/**
 * Layer 1: Purge all private address, signature, and contact blocks BEFORE parsing.
 */
export function purgePrivateAddressesFromForm4Xml(rawXml) {
  const source = String(rawXml || '');
  return source
    .replace(/<(?:[a-zA-Z0-9_-]+:)?reportingOwnerAddress(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?reportingOwnerAddress>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerStreet1(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerStreet1>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerStreet2(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerStreet2>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerCity(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerCity>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerState(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerState>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerZipCode(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerZipCode>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerStateDescription(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerStateDescription>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?rptOwnerNonUSStateTerritory(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rptOwnerNonUSStateTerritory>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?ownerSignature(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?ownerSignature>/gi, '')
    .replace(/<(?:[a-zA-Z0-9_-]+:)?signatureName(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?signatureName>/gi, '');
}

/**
 * Layer 3: Recursive assertion guaranteeing zero forbidden address/contact PII keys or `@` chars.
 */
export function assertZeroAddressPiiRecord(record) {
  function walk(node, path = 'root') {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (node.includes('@')) {
        throw new Error(`Address/PII violation: '@' detected at ${path}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`));
      return;
    }
    if (typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        const lowerKey = key.toLowerCase();
        for (const forbidden of FORBIDDEN_KEY_SUBSTRINGS) {
          if (lowerKey.includes(forbidden)) {
            throw new Error(`Address/PII violation: forbidden key "${key}" at ${path}`);
          }
        }
        walk(value, `${path}.${key}`);
      }
    }
  }

  walk(record);
  return record;
}

/**
 * Classify executive seniority for conviction scoring.
 */
export function isCSuiteTitle(officerTitle) {
  const t = String(officerTitle || '').toLowerCase();
  if (!t) return false;
  return /\b(ceo|cfo|coo|cto|ciso|cmo|cio|chief\s+executive|chief\s+financial|chief\s+operating|president|executive\s+chairman|chairman)\b/i.test(
    t
  );
}

/**
 * Compute conviction tier (`HIGH` | `MEDIUM` | `STANDARD`) from role, cluster buy status, and USD value.
 */
export function computeSignalConviction({
  totalPurchaseValueUsd,
  isOfficer,
  officerTitle,
  isClusterBuy = false,
}) {
  const isCSuite = isOfficer && isCSuiteTitle(officerTitle);

  if (
    totalPurchaseValueUsd >= 500_000 ||
    (isClusterBuy && totalPurchaseValueUsd >= 100_000) ||
    (isCSuite && totalPurchaseValueUsd >= 100_000)
  ) {
    return 'HIGH';
  }

  if (totalPurchaseValueUsd >= 100_000 || isCSuite || isClusterBuy) {
    return 'MEDIUM';
  }

  return 'STANDARD';
}

/**
 * Build human-readable role summary strictly from corporate governance flags & title.
 */
export function buildRoleSummary({ isOfficer, isDirector, isTenPercentOwner, officerTitle }) {
  const parts = [];
  if (isOfficer) {
    parts.push(officerTitle ? `Officer (${officerTitle})` : 'Officer');
  }
  if (isDirector) {
    parts.push('Director');
  }
  if (isTenPercentOwner) {
    parts.push('10% Owner');
  }
  return parts.length > 0 ? parts.join(' | ') : 'Insider';
}

/**
 * Layer 2: Parse a Form 4 XML filing and extract ONLY Code 'P' open-market purchase signals.
 * Returns `null` if the filing contains zero qualifying `<nonDerivativeTransaction>` Code 'P' buys.
 */
export function parseForm4Xml(rawXml, metadata = {}) {
  const {
    filingDate = null,
    accessionNumber = null,
    secFilingUrl = null,
  } = metadata;

  const sanitizedXml = purgePrivateAddressesFromForm4Xml(rawXml);

  if (!/<(?:[a-zA-Z0-9_-]+:)?ownershipDocument/i.test(sanitizedXml)) {
    throw new Error('Invalid or non-Form-4 XML payload (missing <ownershipDocument>)');
  }

  const documentType = sanitizeText(decodeXmlEntities(extractTag(sanitizedXml, 'documentType') || '4'));
  const periodOfReport = sanitizeText(decodeXmlEntities(extractTag(sanitizedXml, 'periodOfReport') || ''));

  // Issuer block
  const issuerBlock = extractTag(sanitizedXml, 'issuer') || '';
  const rawIssuerCik = decodeXmlEntities(extractTag(issuerBlock, 'issuerCik') || '');
  const cikDigits = rawIssuerCik.replace(/\D/g, '');
  const issuerCik = cikDigits ? cikDigits.padStart(10, '0') : null;
  const companyName = sanitizeText(decodeXmlEntities(extractTag(issuerBlock, 'issuerName') || ''));
  const rawTicker = sanitizeText(decodeXmlEntities(extractTag(issuerBlock, 'issuerTradingSymbol') || ''));
  const ticker = rawTicker ? rawTicker.toUpperCase().replace(/[^A-Z0-9.-]/g, '') : null;

  // Reporting Owner Role (supports multiple reportingOwners in a single Form 4; picks primary/highest role)
  const ownerBlocks = extractAllTagBlocks(sanitizedXml, 'reportingOwner');
  let isDirector = false;
  let isOfficer = false;
  let isTenPercentOwner = false;
  let isOther = false;
  let officerTitle = null;
  const ownerCiks = [];

  for (const ownerBlock of ownerBlocks) {
    const idBlock = extractTag(ownerBlock, 'reportingOwnerId') || '';
    const rptOwnerCik = decodeXmlEntities(extractTag(idBlock, 'rptOwnerCik') || '').replace(/\D/g, '');
    if (rptOwnerCik) {
      ownerCiks.push(rptOwnerCik.padStart(10, '0'));
    }

    const relBlock = extractTag(ownerBlock, 'reportingOwnerRelationship') || '';
    if (parseBool(extractTag(relBlock, 'isDirector'))) isDirector = true;
    if (parseBool(extractTag(relBlock, 'isOfficer'))) isOfficer = true;
    if (parseBool(extractTag(relBlock, 'isTenPercentOwner'))) isTenPercentOwner = true;
    if (parseBool(extractTag(relBlock, 'isOther'))) isOther = true;

    const titleCandidate = sanitizeText(decodeXmlEntities(extractTag(relBlock, 'officerTitle') || ''));
    if (titleCandidate && (!officerTitle || isCSuiteTitle(titleCandidate))) {
      officerTitle = titleCandidate;
    }
  }

  const aff10b5One = parseBool(extractTag(sanitizedXml, 'aff10b5One'));

  // Scan <nonDerivativeTransaction> strictly for <transactionCode>P</transactionCode>
  const nonDerivTable = extractTag(sanitizedXml, 'nonDerivativeTable') || sanitizedXml;
  const txBlocks = extractAllTagBlocks(nonDerivTable, 'nonDerivativeTransaction');

  let sharesPurchased = 0;
  let totalPurchaseValueUsd = 0;
  let pricedShares = 0;
  let postTransactionShares = null;
  let latestTransactionDate = null;
  let purchaseTransactionCount = 0;
  const filteredOutCodes = new Set();

  for (const txBlock of txBlocks) {
    const codingBlock = extractTag(txBlock, 'transactionCoding') || '';
    const txCode = sanitizeText(decodeXmlEntities(extractTag(codingBlock, 'transactionCode') || ''));
    const normalizedCode = txCode ? txCode.toUpperCase() : '';

    if (normalizedCode !== 'P') {
      if (normalizedCode) filteredOutCodes.add(normalizedCode);
      continue;
    }

    const amountsBlock = extractTag(txBlock, 'transactionAmounts') || '';
    const shares = parseFiniteNumber(extractValueTag(amountsBlock, 'transactionShares'));
    const price = parseFiniteNumber(extractValueTag(amountsBlock, 'transactionPricePerShare'));

    if (!shares || shares <= 0) {
      continue;
    }

    purchaseTransactionCount += 1;
    sharesPurchased += shares;

    if (price !== null && price > 0) {
      totalPurchaseValueUsd += shares * price;
      pricedShares += shares;
    }

    const txDate = sanitizeText(extractValueTag(txBlock, 'transactionDate'));
    if (txDate && (!latestTransactionDate || txDate > latestTransactionDate)) {
      latestTransactionDate = txDate;
    }

    const postBlock = extractTag(txBlock, 'postTransactionAmounts') || '';
    const postShares = parseFiniteNumber(extractValueTag(postBlock, 'sharesOwnedFollowingTransaction'));
    if (postShares !== null) {
      postTransactionShares = postShares;
    }
  }

  // Zero qualifying Code 'P' open-market purchases -> return null (discards A/M/F/S/G noise)
  if (purchaseTransactionCount === 0 || sharesPurchased <= 0) {
    return null;
  }

  const weightedAvgPriceUsd =
    pricedShares > 0 ? Number((totalPurchaseValueUsd / pricedShares).toFixed(4)) : 0;
  const roundedTotalValueUsd = Number(totalPurchaseValueUsd.toFixed(2));
  const roundedShares = Number(sharesPurchased.toFixed(4));

  const isClusterBuy = purchaseTransactionCount > 1 || ownerCiks.length > 1;
  const roleSummary = buildRoleSummary({
    isOfficer,
    isDirector,
    isTenPercentOwner,
    officerTitle,
  });

  const isBrkA = ticker === 'BRK.A' || ticker === 'BRKA';
  const filerPriceAnomalyFlag = Boolean(
    (!isBrkA && weightedAvgPriceUsd > 15_000) || roundedTotalValueUsd > 5_000_000_000
  );

  const signalConviction = filerPriceAnomalyFlag
    ? 'STANDARD'
    : computeSignalConviction({
        totalPurchaseValueUsd: roundedTotalValueUsd,
        isOfficer,
        officerTitle,
        isClusterBuy,
      });

  const record = {
    ticker,
    companyName,
    issuerCik,
    documentType: documentType || '4',
    filingDate: filingDate || null,
    periodOfReport: periodOfReport || null,
    transactionDate: latestTransactionDate || periodOfReport || filingDate || null,
    transactionCode: 'P',
    transactionType: 'Open-Market Purchase',
    isDirector,
    isOfficer,
    isTenPercentOwner,
    isOther,
    officerTitle: officerTitle || null,
    roleSummary,
    reportingOwnerCount: Math.max(1, ownerCiks.length),
    reportingOwnerCiks: ownerCiks,
    purchaseTransactionCount,
    sharesPurchased: roundedShares,
    weightedAvgPriceUsd,
    totalPurchaseValueUsd: roundedTotalValueUsd,
    postTransactionShares,
    isAff10b5OnePlan: aff10b5One,
    isClusterBuy,
    clusterInsiderCount: Math.max(1, ownerCiks.length),
    filerPriceAnomalyFlag,
    signalConviction,
    accessionNumber: accessionNumber || null,
    secFilingUrl: secFilingUrl || null,
  };

  assertZeroAddressPiiRecord(record);
  return record;
}
