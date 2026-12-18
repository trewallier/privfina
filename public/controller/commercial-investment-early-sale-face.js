/**
 * Family-registered face/accrued resolvers for ADR 0058 premature sale.
 * Keeps product branching on the commercial family registry (ADR 0040).
 */
import {
  deriveBmapAccruedInterestAmount,
  deriveFixmapAccruedInterestAmount,
  deriveKtvAccruedInterestAmount,
  deriveMappAccruedInterestAmount,
  derivePmapAccruedInterestAmount,
  listMappIntermediateKamatjuttatasDatesIso,
  resolveMappCompoundedFaceAsOf
} from '@finance_engine/browser'

export function resolveDkjEarlySaleFaceAndAccrued(specInputs) {
  const faceHuf = Number(specInputs.faceValue ?? specInputs.principal)
  return { faceHuf, accruedHuf: 0, kamatjuttatasDatesIso: [] }
}

export function resolveMappEarlySaleFaceAndAccrued(specInputs, settleIso) {
  const faceHuf = resolveMappCompoundedFaceAsOf(specInputs, settleIso)
  const accruedHuf = deriveMappAccruedInterestAmount({
    ...specInputs,
    principal: faceHuf,
    purchaseDate: settleIso
  })
  return {
    faceHuf,
    accruedHuf,
    kamatjuttatasDatesIso: listMappIntermediateKamatjuttatasDatesIso(specInputs)
  }
}

function makeDirtyBidEarlySaleFaceAndAccrued(deriveAccrued) {
  return (specInputs, settleIso) => {
    const faceHuf = Number(specInputs.principal)
    const accruedHuf = deriveAccrued({ ...specInputs, purchaseDate: settleIso })
    return { faceHuf, accruedHuf, kamatjuttatasDatesIso: [] }
  }
}

export const resolvePmapEarlySaleFaceAndAccrued = makeDirtyBidEarlySaleFaceAndAccrued(
  derivePmapAccruedInterestAmount
)
export const resolveBmapEarlySaleFaceAndAccrued = makeDirtyBidEarlySaleFaceAndAccrued(
  deriveBmapAccruedInterestAmount
)
export const resolveFixmapEarlySaleFaceAndAccrued = makeDirtyBidEarlySaleFaceAndAccrued(
  deriveFixmapAccruedInterestAmount
)
export const resolveKtvEarlySaleFaceAndAccrued = makeDirtyBidEarlySaleFaceAndAccrued(
  deriveKtvAccruedInterestAmount
)
