/**
 * Browser-side Merkle proof verification.
 *
 * Mirrors the server-side algorithm in src/services/merkleService.js so a
 * client can verify DOI membership without trusting the server response.
 */

import { sha256, stringToHex } from 'viem';

function sha256Hex(input) {
  return sha256(stringToHex(input)).slice(2);
}

function normalizeDoi(doi) {
  return String(doi).trim().toLowerCase();
}

/**
 * Verify a proof step-by-step, returning intermediate hashes.
 *
 * @param {string} doi
 * @param {object} proof - Must contain proof.path from the server.
 * @returns {Promise<{steps: Array, rootVerified: boolean}>}
 */
export async function verifyDoiProofPath(doi, proof) {
  const results = [];
  let currentHash = sha256Hex(normalizeDoi(doi));

  const leafVerified =
    currentHash === proof.leafHash &&
    normalizeDoi(doi) === proof.doi &&
    proof.siblings.length === proof.path.length;
  for (const [index, step] of proof.path.entries()) {
    const sibling = proof.siblings[index];
    const combined =
      step.siblingSide === 'left' ? step.siblingHash + currentHash : currentHash + step.siblingHash;
    const recomputed = sha256Hex(combined);
    results.push({
      step: step.step,
      inputHash: currentHash,
      siblingHash: step.siblingHash,
      siblingSide: step.siblingSide,
      serverOutputHash: step.outputHash,
      clientOutputHash: recomputed,
      verified:
        recomputed === step.outputHash &&
        currentHash === step.inputHash &&
        sibling?.hash === step.siblingHash &&
        sibling?.side === step.siblingSide &&
        ['left', 'right'].includes(step.siblingSide),
    });
    currentHash = recomputed;
  }

  return { steps: results, rootVerified: leafVerified && currentHash === proof.root };
}
