export const SITE_NAME = "Antilla Stay";
export const REFERENCE_PREFIX = "ANT";
export const SITE_TAGLINE = "Guadeloupe";
export const CONTACT_EMAIL = "villaguadeloupe14@gmail.com";
/** Numéro au format international sans espaces ni le 0 initial pour wa.me */
export const WHATSAPP_NUMBER = "33757752490";
export const WHATSAPP_DISPLAY = "+33 7 57 75 24 90";
export const WHATSAPP_LINK = `https://wa.me/${WHATSAPP_NUMBER}`;

export const CHECK_IN_TIME = "10h00";
export const CHECK_OUT_TIME = "15h00";
export const SCHEDULE_LABEL = `Arrivée à partir de ${CHECK_IN_TIME} / Départ avant ${CHECK_OUT_TIME}`;

export const DEPOSIT_RATE = 0.5;

export type PaymentOption =
  "full_with_deposit" | "full_no_deposit" | "partial_with_deposit" | "partial_no_deposit";

export const PAYMENT_OPTIONS: {
  key: PaymentOption;
  label: string;
  description: string;
  icon: string;
}[] = [
  {
    key: "full_with_deposit",
    label: "Règlement total avec caution",
    description: "Vous réglez la totalité du séjour et la caution dès maintenant.",
    icon: "fa-solid fa-shield-halved",
  },
  {
    key: "full_no_deposit",
    label: "Règlement total sans caution",
    description: "Vous réglez la totalité du séjour, la caution reste à voir sur place.",
    icon: "fa-solid fa-wallet",
  },
  {
    key: "partial_with_deposit",
    label: "Acompte avec caution",
    description: "Vous réglez 50 % du séjour et la caution, le solde plus tard.",
    icon: "fa-solid fa-piggy-bank",
  },
  {
    key: "partial_no_deposit",
    label: "Acompte sans caution",
    description: "Vous réglez seulement 50 % du séjour, le solde plus tard.",
    icon: "fa-solid fa-hand-holding-dollar",
  },
];

export function paymentOptionLabel(key: string) {
  return PAYMENT_OPTIONS.find((o) => o.key === key)?.label ?? "Règlement";
}

export function requiresDeposit(option: PaymentOption | string) {
  return option === "full_with_deposit" || option === "partial_with_deposit";
}

export function isPartial(option: PaymentOption | string) {
  return option === "partial_with_deposit" || option === "partial_no_deposit";
}

// ─── Source unique de calcul ───────────────────────────────────────────────

/** Type renvoyé par computeBreakdown */
export type Breakdown = {
  standardAmount: number;        // hébergement tarif normal
  surchargeAmount: number;       // hébergement majoration +15 %
  cleaningFee: number;           // frais de ménage
  total: number;                 // standardAmount + surchargeAmount + cleaningFee (caution EXCLUE)
  standardGuests: number;
  surchargedGuests: number;
  standardPricePerPerson: number;
  surchargedPricePerPerson: number;
  hasSurcharge: boolean;
};

/**
 * Source unique de calcul pour tout le site — côté client et côté serveur.
 *
 * Vérifications :
 *  tarif 35 €, seuil 4, ménage 80 €
 *  6 pers × 7 nuits  → 980 + 563,50 + 80 = 1 623,50  acompte 811,75
 *  4 pers × 4 nuits  → 560 + 0      + 80 = 640        acompte 320
 *  6 pers × 4 nuits sans seuil → 840 + 0 + 80 = 920   acompte 460
 */
export function computeBreakdown(
  pricePerPerson: number,
  guests: number,
  nights: number,
  threshold: number | null | undefined,
  capacity: number | null | undefined,
  cleaningFeeInput: number,
): Breakdown {
  const p   = Number(pricePerPerson) || 0;
  const g   = Math.max(0, Math.round(Number(guests)  || 0));
  const n   = Math.max(0, Math.round(Number(nights)  || 0));
  const fee = Math.round((Number(cleaningFeeInput) || 0) * 100) / 100;

  // Seuil : threshold si > 0, sinon capacity (pas de majoration)
  const t =
    threshold != null && Number(threshold) > 0
      ? Number(threshold)
      : capacity != null && Number(capacity) > 0
        ? Number(capacity)
        : 0;

  const hasSurcharge = t > 0 && g > t;
  const standardGuests       = hasSurcharge ? Math.min(g, t) : g;
  const surchargedGuests     = hasSurcharge ? Math.max(0, g - t) : 0;
  const surchargedPPP        = Math.round(p * 1.15 * 100) / 100;

  const standardAmount  = Math.round(standardGuests   * n * p   * 100) / 100;
  const surchargeAmount = hasSurcharge
    ? Math.round(surchargedGuests * n * surchargedPPP * 100) / 100
    : 0;
  const total = Math.round((standardAmount + surchargeAmount + fee) * 100) / 100;

  return {
    standardAmount,
    surchargeAmount,
    cleaningFee: fee,
    total,
    standardGuests,
    surchargedGuests,
    standardPricePerPerson: p,
    surchargedPricePerPerson: surchargedPPP,
    hasSurcharge,
  };
}

// ─── Rétrocompatibilité d'affichage (ne pas utiliser pour les montants) ────

export type PricingBreakdown = {
  standardGuests: number;
  surchargedGuests: number;
  standardPricePerPerson: number;
  surchargedPricePerPerson: number;
  standardTotal: number;
  surchargedTotal: number;
  total: number;
  hasSurcharge: boolean;
};

/** @deprecated Utiliser computeBreakdown. N'inclut PAS les frais de ménage. */
export function computePricingBreakdown(
  pricePerPerson: number,
  guests: number,
  nights: number,
  threshold?: number | null,
  capacity?: number | null,
): PricingBreakdown {
  const bd = computeBreakdown(pricePerPerson, guests, nights, threshold, capacity, 0);
  return {
    standardGuests:        bd.standardGuests,
    surchargedGuests:      bd.surchargedGuests,
    standardPricePerPerson: bd.standardPricePerPerson,
    surchargedPricePerPerson: bd.surchargedPricePerPerson,
    standardTotal:         bd.standardAmount,
    surchargedTotal:       bd.surchargeAmount,
    total:                 bd.total,
    hasSurcharge:          bd.hasSurcharge,
  };
}

// ─── Helpers de tarification ───────────────────────────────────────────────

/**
 * Total séjour ménage inclus (paramètre obligatoire).
 * Passer 0 explicitement pour les calculs indicatifs par nuit (ex : prix nuitée sans ménage).
 */
export function computeTotal(
  pricePerPerson: number,
  guests: number,
  nights: number,
  threshold: number | null | undefined,
  capacity: number | null | undefined,
  cleaningFee: number,
): number {
  return computeBreakdown(pricePerPerson, guests, nights, threshold, capacity, cleaningFee).total;
}

/** Capacité standard = pricing_threshold si > 0, sinon capacity */
export function getVillaStandardCapacity(villa: {
  capacity: number;
  pricing_threshold?: number | null;
}): number {
  const t =
    villa.pricing_threshold != null && Number(villa.pricing_threshold) > 0
      ? Number(villa.pricing_threshold)
      : 0;
  return t > 0 ? t : Math.max(1, Number(villa.capacity) || 1);
}

/** Prix indicatif par nuit (sans frais de ménage — ponctuels par séjour) */
export function computeVillaNightlyPrice(villa: {
  price_per_person: number;
  capacity: number;
  pricing_threshold?: number | null;
}): number {
  const stdCap = getVillaStandardCapacity(villa);
  return computeBreakdown(villa.price_per_person, stdCap, 1, villa.pricing_threshold, villa.capacity, 0).total;
}

/** Montant dû maintenant (acompte 50 % ou totalité + caution éventuelle) */
export function computeDueNow(option: PaymentOption | string, total: number, deposit: number): number {
  const base = isPartial(option)
    ? Math.round(total * DEPOSIT_RATE * 100) / 100
    : total;
  return Math.round((base + (requiresDeposit(option) ? deposit : 0)) * 100) / 100;
}

/** Engagement total client (séjour ménage inclus + caution si encaissée) */
export function computeCommitment(option: PaymentOption | string, total: number, deposit: number): number {
  return Math.round((total + (requiresDeposit(option) ? deposit : 0)) * 100) / 100;
}

// ─── Constantes légales / documentaires ────────────────────────────────────

/** Affiché sur les justificatifs — à valider avec le client. */
export const BALANCE_NOTICE =
  "À défaut de règlement du solde à la date indiquée, la réservation peut être annulée.";

/** Affiché sur les justificatifs — à valider avec le client. */
export const CAUTION_NOTICE = "Elle est remboursable à l'issue du séjour.";

// ─── Règle du solde ─────────────────────────────────────────────────────────

export type BalanceInfo = {
  /** Montant à régler maintenant (acompte ou totalité + caution éventuelle) */
  dueNow: number;
  /** Solde séjour à régler plus tard (0 si paiement total ; caution jamais incluse) */
  laterAmount: number;
  /** Engagement total − amount_paid ; ≤ 0 ⟹ settled */
  remainingAmount: number;
  /** Date limite de règlement du solde (48 h avant check_in), null si laterAmount = 0 */
  dueDate: Date | null;
  /** true si laterAmount > 0 et l'échéance est dépassée ou à < 1 j de la demande */
  immediate: boolean;
  /** true si remainingAmount ≤ 0 */
  settled: boolean;
};

/**
 * Calcule la règle du solde à partir d'une réservation enregistrée.
 * Aucun paramètre flottant : tout vient de la réservation (valeurs déjà arrondies en base).
 *
 * Vérification avec total 1 623,50 € et caution 500 € :
 *   partial_with_deposit  → dueNow 1 311,75 €, laterAmount 811,75 €
 *   partial_no_deposit    → dueNow   811,75 €, laterAmount 811,75 €
 *   full_with_deposit     → dueNow 2 123,50 €, laterAmount 0 €
 *   full_no_deposit       → dueNow 1 623,50 €, laterAmount 0 €
 */
export function computeBalance(reservation: {
  payment_option: string;
  total_amount: number;
  deposit: number;
  amount_paid: number;
  check_in: string;
  created_at?: string | null;
}): BalanceInfo {
  const total   = Number(reservation.total_amount);
  const deposit = Number(reservation.deposit);
  const paid    = Number(reservation.amount_paid);
  const option  = reservation.payment_option;

  const dueNow      = computeDueNow(option, total, deposit);
  const commitment  = computeCommitment(option, total, deposit);
  const laterAmount = Math.max(0, Math.round((commitment - dueNow) * 100) / 100);
  const remainingAmount = Math.max(0, Math.round((commitment - paid) * 100) / 100);
  const settled = remainingAmount <= 0;

  // Échéance = arrivée − 2 jours (48 h avant le check_in)
  let dueDate: Date | null = null;
  let immediate = false;
  if (laterAmount > 0) {
    const checkIn = new Date(`${reservation.check_in}T12:00:00`);
    dueDate = new Date(checkIn.getTime() - 2 * 24 * 60 * 60 * 1000);
    // Référence : date de la demande (created_at) ou maintenant
    const ref = reservation.created_at ? new Date(reservation.created_at) : new Date();
    const msUntilDue = dueDate.getTime() - ref.getTime();
    immediate = msUntilDue < 24 * 60 * 60 * 1000; // < 1 jour
  }

  return { dueNow, laterAmount, remainingAmount, dueDate, immediate, settled };
}

/** Optimise automatiquement les URLs d'images (Unsplash / Supabase) avec format WebP et compression */
export function optimizeImageUrl(url: string, width = 800, quality = 75): string {
  if (!url || typeof url !== "string") return url;
  const trimmed = url.trim();
  if (trimmed.includes("images.unsplash.com")) {
    try {
      const urlObj = new URL(trimmed);
      urlObj.searchParams.set("auto", "format");
      urlObj.searchParams.set("fit", "crop");
      urlObj.searchParams.set("w", String(width));
      urlObj.searchParams.set("q", String(quality));
      urlObj.searchParams.set("fm", "webp");
      return urlObj.toString();
    } catch {
      return trimmed;
    }
  }
  if (
    trimmed.includes("supabase.co/storage/v1/object/public") ||
    trimmed.includes("lovable.cloud/storage")
  ) {
    if (!trimmed.includes("?")) {
      return `${trimmed}?width=${width}&quality=${quality}&format=webp`;
    }
  }
  return trimmed;
}
