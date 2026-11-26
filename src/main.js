/**
 * Apify Actor Entrypoint — SEC Form 4 Insider Cluster-Buy Radar.
 *
 * Implements strict Pay-Per-Event (PPE) Zero-Charge Protection:
 * - Event name: `insider-buy-extracted` ($0.01 / signal = $10.00 / 1,000).
 * - Charges ONLY for valid Code 'P' open-market purchase signals meeting all user filters.
 * - If 0 qualifying insider buys are found, `Actor.charge()` is NEVER called ($0 cost).
 * - Respects user spending limits via `chargeResult.eventChargeLimitReached`.
 */

import { Actor, log } from 'apify';
import { collectInsiderClusterBuys } from './collector.js';

export const CHARGE_EVENT_NAME = 'insider-buy-extracted';

await Actor.init();

try {
  const input = (await Actor.getInput()) || {};
  const {
    daysBack = 7,
    maxFilingsToScan = 40,
    minPurchaseValueUsd = 25000,
    tickers = [],
    onlyOfficersAndDirectors = true,
  } = input;

  log.info(
    `Starting SEC Form 4 Insider Cluster-Buy scan (daysBack=${daysBack}, maxFilingsToScan=${maxFilingsToScan}, minPurchaseValueUsd=${minPurchaseValueUsd}, onlyOfficersAndDirectors=${onlyOfficersAndDirectors}, tickers=${JSON.stringify(tickers)}).`
  );

  const { results, stats } = await collectInsiderClusterBuys({
    daysBack,
    maxFilingsToScan,
    minPurchaseValueUsd,
    tickers,
    onlyOfficersAndDirectors,
    logger: log,
  });

  let chargedCount = 0;
  let limitReached = false;

  for (const record of results) {
    const chargeResult = await Actor.charge({
      eventName: CHARGE_EVENT_NAME,
      count: 1,
    });

    const outputRecord = {
      ...record,
      charged: true,
    };

    await Actor.pushData(outputRecord);
    chargedCount += 1;

    log.info(
      `[INSIDER BUY] ${record.ticker || 'N/A'} (${record.companyName}) | ${record.roleSummary} | Shares=${record.sharesPurchased.toLocaleString()} @ $${record.weightedAvgPriceUsd} = $${record.totalPurchaseValueUsd.toLocaleString()} | Cluster=${record.isClusterBuy} | Conviction=${record.signalConviction} [CHARGED]`
    );

    if (chargeResult?.eventChargeLimitReached) {
      limitReached = true;
      log.warning(
        'User max pay-per-event charge limit reached. Stopping gracefully.'
      );
      break;
    }
  }

  if (chargedCount === 0) {
    log.info(
      `No qualifying Code 'P' open-market insider buys found (EFTS Hits=${stats.totalEftsHits}, XMLs Scanned=${stats.xmlScannedCount}, Non-Purchase Noise Filtered=${stats.nonPurchaseSkippedCount}). Zero-Charge Protection active: ChargedEvents=0 ($0.00).`
    );
  } else {
    log.info(
      `Completed! Matched=${chargedCount} | XMLsScanned=${stats.xmlScannedCount} | NoiseFiltered=${stats.nonPurchaseSkippedCount} | ChargedEvents=${chargedCount} | BudgetLimitReached=${limitReached}`
    );
  }
} finally {
  await Actor.exit();
}
