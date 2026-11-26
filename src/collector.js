/**
 * SEC Form 4 Insider Cluster-Buy Radar Collector & Cluster Detection Engine.
 *
 * Pipeline:
 * 1. Queries SEC EDGAR EFTS full-text index (`forms=4`) for the specified lookback window & optional tickers.
 * 2. Respects `maxFilingsToScan` (default prefill `30` -> ~5-8s fast scan) and SEC Fair Access rate limit (<= 4 req/s).
 * 3. Fetches raw Form 4 XML (bypassing XSLT HTML folders) and parses strictly for Code 'P' open-market purchases.
 * 4. Enforces `onlyOfficersAndDirectors` and `minPurchaseValueUsd` filters.
 * 5. Cross-filing Cluster-Buy Detection:
 *    - Marks `isClusterBuy = true` when an issuer has multiple distinct Form 4 buyers, multiple reporting owners,
 *      or multiple Code 'P' purchase transactions in the scan window.
 *    - Upgrades `clusterInsiderCount` and `signalConviction` (`HIGH` / `MEDIUM` / `STANDARD`) accordingly.
 */

import {
  buildRawForm4XmlUrl,
  fetchEftsForm4Page,
  fetchForm4Xml,
} from './secClient.js';
import {
  assertZeroAddressPiiRecord,
  computeSignalConviction,
  parseForm4Xml,
} from './xmlParser.js';

const EFTS_PAGE_SIZE = 100;

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Normalize ticker input array to uppercase clean symbols.
 */
export function normalizeTickers(tickers) {
  if (!Array.isArray(tickers)) return [];
  return [...new Set(
    tickers
      .map((t) => String(t || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, ''))
      .filter(Boolean)
  )];
}

/**
 * Apply cross-filing cluster-buy detection across all extracted Form 4 Code 'P' records.
 * Mutates a cloned array and returns enriched, sorted records.
 */
export function enrichClusterBuySignals(records) {
  const issuerStats = new Map();

  for (const rec of records) {
    const key = rec.issuerCik || rec.ticker || rec.companyName;
    if (!key) continue;

    if (!issuerStats.has(key)) {
      issuerStats.set(key, {
        filingCount: 0,
        ownerCiks: new Set(),
        totalTxCount: 0,
        clusterTotalValueUsd: 0,
      });
    }

    const bucket = issuerStats.get(key);
    bucket.filingCount += 1;
    bucket.totalTxCount += Number(rec.purchaseTransactionCount) || 1;
    bucket.clusterTotalValueUsd += Number(rec.totalPurchaseValueUsd) || 0;
    for (const ownerCik of rec.reportingOwnerCiks || []) {
      bucket.ownerCiks.add(ownerCik);
    }
  }

  return records.map((rec) => {
    const key = rec.issuerCik || rec.ticker || rec.companyName;
    const bucket = key ? issuerStats.get(key) : null;

    const distinctInsiders = bucket ? Math.max(1, bucket.ownerCiks.size, bucket.filingCount) : 1;
    const isCrossFilingCluster = bucket
      ? bucket.filingCount > 1 || bucket.ownerCiks.size > 1 || bucket.totalTxCount > 1
      : false;
    const isClusterBuy = Boolean(rec.isClusterBuy || isCrossFilingCluster);

    const signalConviction = rec.filerPriceAnomalyFlag
      ? 'STANDARD'
      : computeSignalConviction({
          totalPurchaseValueUsd: rec.totalPurchaseValueUsd,
          isOfficer: rec.isOfficer,
          officerTitle: rec.officerTitle,
          isClusterBuy,
        });

    // Omit internal reportingOwnerCiks array from final dataset item while keeping count
    const { reportingOwnerCiks: _internalOwnerCiks, ...cleanRecord } = rec;

    const enriched = {
      ...cleanRecord,
      isClusterBuy,
      clusterInsiderCount: distinctInsiders,
      clusterTotalValueUsd: bucket
        ? Number(bucket.clusterTotalValueUsd.toFixed(2))
        : rec.totalPurchaseValueUsd,
      signalConviction,
    };

    return assertZeroAddressPiiRecord(enriched);
  });
}

/**
 * Collect real Form 4 Code 'P' open-market insider purchase signals from SEC EDGAR.
 */
export async function collectInsiderClusterBuys(options = {}) {
  const {
    daysBack = 7,
    maxFilingsToScan = 40,
    minPurchaseValueUsd = 25000,
    tickers = [],
    onlyOfficersAndDirectors = true,
    logger = console,
    referenceDate = new Date(),
    userAgent,
    minIntervalMs,
  } = options;

  const cleanDaysBack = Math.max(1, Math.min(365, Number(daysBack) || 7));
  const scanCap = Math.max(1, Math.min(1000, Number(maxFilingsToScan) || 40));
  const minUsd = Math.max(0, Number(minPurchaseValueUsd) || 0);
  const cleanTickers = normalizeTickers(tickers);

  const endDate = formatUtcDate(referenceDate);
  const startDate = formatUtcDate(
    new Date(referenceDate.getTime() - cleanDaysBack * 86_400_000)
  );

  const rawMatches = [];
  const seenAccessions = new Set();

  let eftsFrom = 0;
  let totalEftsHits = 0;
  let xmlScannedCount = 0;
  let nonPurchaseSkippedCount = 0;
  let belowThresholdSkippedCount = 0;
  let nonOfficerDirectorSkippedCount = 0;
  let tickerMismatchSkippedCount = 0;

  const maxEftsOffset = 2000;

  while (xmlScannedCount < scanCap && eftsFrom < maxEftsOffset) {
    const pageData = await fetchEftsForm4Page({
      startDate,
      endDate,
      from: eftsFrom,
      tickers: cleanTickers,
      userAgent,
      minIntervalMs,
    });

    const hits = pageData?.hits?.hits || [];
    totalEftsHits = pageData?.hits?.total?.value ?? hits.length;

    if (hits.length === 0) {
      break;
    }

    for (const hit of hits) {
      if (xmlScannedCount >= scanCap) {
        break;
      }

      const source = hit?._source || {};
      const accessionNumber = String(source.adsh || '').trim();
      const cik = source.ciks?.[0] || '';
      if (!accessionNumber || !cik || seenAccessions.has(accessionNumber)) {
        continue;
      }
      seenAccessions.add(accessionNumber);

      const idParts = String(hit?._id || '').split(':');
      const xmlFileName = idParts[1] || 'primary_doc.xml';
      const secFilingUrl = buildRawForm4XmlUrl({
        cik,
        accessionNumber,
        xmlFileName,
      });

      try {
        xmlScannedCount += 1;
        const rawXml = await fetchForm4Xml(secFilingUrl, {
          userAgent,
          minIntervalMs,
        });

        const parsed = parseForm4Xml(rawXml, {
          filingDate: source.file_date || null,
          accessionNumber,
          secFilingUrl,
        });

        if (!parsed) {
          nonPurchaseSkippedCount += 1;
          continue;
        }

        // Exact ticker verification when user specified tickers
        if (
          cleanTickers.length > 0 &&
          (!parsed.ticker || !cleanTickers.includes(parsed.ticker))
        ) {
          tickerMismatchSkippedCount += 1;
          continue;
        }

        if (onlyOfficersAndDirectors && !parsed.isOfficer && !parsed.isDirector) {
          nonOfficerDirectorSkippedCount += 1;
          continue;
        }

        if (parsed.totalPurchaseValueUsd < minUsd) {
          belowThresholdSkippedCount += 1;
          continue;
        }

        rawMatches.push(parsed);
      } catch (err) {
        if (logger?.warning) {
          logger.warning(`Skipping Form 4 filing ${accessionNumber}: ${err.message}`);
        }
      }
    }

    eftsFrom += EFTS_PAGE_SIZE;
    if (eftsFrom >= totalEftsHits) {
      break;
    }
  }

  const results = enrichClusterBuySignals(rawMatches).sort(
    (a, b) =>
      Number(Boolean(a.filerPriceAnomalyFlag)) - Number(Boolean(b.filerPriceAnomalyFlag)) ||
      b.totalPurchaseValueUsd - a.totalPurchaseValueUsd
  );

  return {
    results,
    stats: {
      startDate,
      endDate,
      totalEftsHits,
      xmlScannedCount,
      nonPurchaseSkippedCount,
      belowThresholdSkippedCount,
      nonOfficerDirectorSkippedCount,
      tickerMismatchSkippedCount,
      matchedCount: results.length,
    },
  };
}
