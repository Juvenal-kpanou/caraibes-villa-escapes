import { useQuery } from "@tanstack/react-query";
import {
  BALANCE_NOTICE,
  CAUTION_NOTICE,
  SCHEDULE_LABEL,
  SITE_NAME,
  WHATSAPP_DISPLAY,
  WHATSAPP_LINK,
  computeBalance,
  computeBreakdown,
  paymentOptionLabel,
  requiresDeposit,
} from "@/lib/site";
import { STATUS_LABELS, bankSettingsQuery, formatDateFr, formatEUR } from "@/lib/villas";

// ─── Type ──────────────────────────────────────────────────────────────────

export type VoucherReservation = {
  reference: string;
  guest_name: string;
  guest_email?: string;
  guest_phone?: string;
  guest_address?: string | null;
  guests: number;
  children?: number | null;
  check_in: string;
  check_out: string;
  nights: number;
  price_per_person: number;
  cleaning_fee?: number | null;
  deposit: number;
  total_amount: number;
  amount_paid: number;
  amount_due_now: number;
  payment_option: string;
  status: string;
  created_at?: string | null;
  pricing_threshold?: number | null;
  pricing_threshold_used?: number | null;
  standard_amount?: number | null;
  surcharge_amount?: number | null;
  villas?: {
    name: string;
    location: string;
    pricing_threshold?: number | null;
    capacity?: number | null;
  } | null;
};

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Retourne le breakdown depuis les valeurs stockées, ou recalcule en repli. */
function getBreakdown(r: VoucherReservation) {
  const cleaningFee = Number(r.cleaning_fee ?? 0);
  // Repli : recalcul si les champs stockés sont absents (anciennes réservations)
  if (r.standard_amount == null || r.surcharge_amount == null) {
    const threshold = r.villas?.pricing_threshold ?? r.pricing_threshold_used ?? r.pricing_threshold;
    const capacity = (r.villas as { capacity?: number | null } | null | undefined)?.capacity;
    return computeBreakdown(Number(r.price_per_person), r.guests, r.nights, threshold, capacity, cleaningFee);
  }
  // Lecture des valeurs enregistrées
  const standardAmount = Number(r.standard_amount);
  const surchargeAmount = Number(r.surcharge_amount);
  const total = Number(r.total_amount);
  const threshold = r.pricing_threshold_used ?? r.villas?.pricing_threshold ?? r.pricing_threshold;
  const tEffective = Number(threshold ?? 0);
  const hasSurcharge = surchargeAmount > 0;
  const standardGuests = hasSurcharge && tEffective > 0 ? tEffective : r.guests;
  const surchargedGuests = hasSurcharge ? Math.max(0, r.guests - standardGuests) : 0;
  const p = Number(r.price_per_person);
  return {
    standardAmount,
    surchargeAmount,
    cleaningFee,
    total,
    standardGuests,
    surchargedGuests,
    standardPricePerPerson: p,
    surchargedPricePerPerson: Math.round(p * 1.15 * 100) / 100,
    hasSurcharge,
  };
}

// ─── Composant ─────────────────────────────────────────────────────────────

export function ReservationVoucher({
  reservation,
  kind,
}: {
  reservation: VoucherReservation;
  kind: "demande" | "confirmation";
}) {
  const { data: bank } = useQuery(bankSettingsQuery());
  const bd = getBreakdown(reservation);
  const balance = computeBalance(reservation);
  const { dueNow, laterAmount, remainingAmount, dueDate, immediate, settled } = balance;
  const hasDeposit = requiresDeposit(reservation.payment_option);
  const caution = Number(reservation.deposit);
  const paid = Number(reservation.amount_paid);

  const isConfirmation = kind === "confirmation";

  return (
    <div className="rounded-3xl border border-border bg-card p-4 sm:p-6 shadow-soft print:border-0 print:shadow-none min-w-0 w-full overflow-hidden overflow-x-auto">

      {/* ── En-tête ─────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-display text-2xl break-words">{SITE_NAME}</p>
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground leading-relaxed">
            {isConfirmation ? "Confirmation de réservation" : "Demande de réservation"}
          </p>
        </div>
        <div className="sm:text-right min-w-0">
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Référence</p>
          <p className="font-display text-lg sm:text-xl tracking-wider text-primary break-all">
            {reservation.reference}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Statut :{" "}
            <span className={`font-semibold ${isConfirmation ? "text-palm" : "text-amber-700"}`}>
              {isConfirmation
                ? "Paiement confirmé"
                : STATUS_LABELS[reservation.status] ?? reservation.status}
            </span>
          </p>
          {reservation.created_at && (
            <p className="text-xs text-muted-foreground">
              Demande du {formatDateFr(reservation.created_at)}
            </p>
          )}
        </div>
      </div>

      {/* ── Corps : villa + client | montants ───────────────────────── */}
      <div className="flex flex-col gap-5 py-5 md:grid md:grid-cols-2 md:gap-6">

        {/* Colonne gauche : villa & client */}
        <div className="space-y-2 text-sm min-w-0 break-words">
          <h3 className="font-display text-lg break-words">{reservation.villas?.name ?? "Villa"}</h3>
          <p className="text-muted-foreground">
            <i className="fa-solid fa-location-dot mr-1.5 text-primary" aria-hidden="true" />
            {reservation.villas?.location ?? "Guadeloupe"}
          </p>
          <p className="break-words">
            <span className="text-muted-foreground">Client : </span>
            {reservation.guest_name}
          </p>
          {reservation.guest_email && (
            <p className="break-words">
              <span className="text-muted-foreground">E-mail : </span>
              {reservation.guest_email}
            </p>
          )}
          {reservation.guest_phone && (
            <p className="break-words">
              <span className="text-muted-foreground">Téléphone : </span>
              {reservation.guest_phone}
            </p>
          )}
          {reservation.guest_address && (
            <p className="break-words">
              <span className="text-muted-foreground">Adresse : </span>
              {reservation.guest_address}
            </p>
          )}
          <p>
            <span className="text-muted-foreground">Arrivée : </span>
            {formatDateFr(reservation.check_in)} à 10h00
          </p>
          <p>
            <span className="text-muted-foreground">Départ : </span>
            {formatDateFr(reservation.check_out)} avant 15h00
          </p>
          <p>
            <span className="text-muted-foreground">Séjour : </span>
            Adultes : {reservation.guests}, enfants : {Number(reservation.children ?? 0)} (gratuits) ·{" "}
            {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}
          </p>
          <p className="text-xs text-muted-foreground">{SCHEDULE_LABEL}</p>
        </div>

        {/* Colonne droite : détail montant */}
        <div className="space-y-2 rounded-2xl bg-secondary/50 p-4 sm:p-5 text-sm min-w-0 w-full overflow-x-auto">
          <p className="font-semibold">Détail du séjour</p>

          {/* Hébergement */}
          {bd.hasSurcharge ? (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p className="break-words">
                {bd.standardGuests} adulte{bd.standardGuests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
                × {formatEUR(bd.standardPricePerPerson)}{" "}
                = <strong className="text-foreground">{formatEUR(bd.standardAmount)}</strong>
              </p>
              <p className="text-amber-800 font-medium break-words">
                + {bd.surchargedGuests} adulte{bd.surchargedGuests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
                × {formatEUR(bd.surchargedPricePerPerson)} (+15 %){" "}
                = <strong className="text-foreground">{formatEUR(bd.surchargeAmount)}</strong>
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground break-words text-xs">
              {reservation.guests} adulte{reservation.guests > 1 ? "s" : ""} × {reservation.nights} nuit{reservation.nights > 1 ? "s" : ""}{" "}
              × {formatEUR(Number(reservation.price_per_person))}{" "}
              = <strong className="text-foreground">{formatEUR(bd.standardAmount)}</strong>
            </p>
          )}

          {Number(reservation.children ?? 0) > 0 && (
            <div className="flex justify-between gap-2 flex-wrap text-xs text-muted-foreground">
              <span>Enfants (gratuits) : {Number(reservation.children ?? 0)}</span>
              <span>{formatEUR(0)}</span>
            </div>
          )}

          <div className="flex justify-between gap-2 flex-wrap text-xs text-muted-foreground">
            <span>Frais de ménage</span>
            <span>{formatEUR(bd.cleaningFee)}</span>
          </div>

          <div className="flex justify-between gap-2 flex-wrap border-t border-border pt-1.5 font-semibold">
            <span>Total du séjour</span>
            <span>{formatEUR(bd.total)}</span>
          </div>

          {/* Caution — séparée, hors total */}
          <div className="mt-1 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs">
            {hasDeposit ? (
              <p>
                <span className="font-semibold">Caution {formatEUR(caution)}</span> — incluse dans le
                montant à régler maintenant. {CAUTION_NOTICE}
              </p>
            ) : (
              <p>
                <span className="font-semibold">Caution {formatEUR(caution)}</span> — à régler sur
                place à l&apos;arrivée. {CAUTION_NOTICE}
              </p>
            )}
          </div>

          {/* À régler maintenant */}
          <div className="rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 space-y-1">
            <p className="font-semibold text-sm">
              <i className="fa-solid fa-euro-sign mr-1.5 text-primary" aria-hidden="true" />
              À régler maintenant : {formatEUR(dueNow)}
            </p>
            <p className="text-xs text-muted-foreground">
              {paymentOptionLabel(reservation.payment_option)}
              {hasDeposit ? ` (acompte ou total séjour + caution ${formatEUR(caution)})` : ""}
            </p>
          </div>

          {/* Solde différé ou soldé */}
          {laterAmount > 0 ? (
            <div className="rounded-xl border border-amber-400/40 bg-amber-50/60 dark:bg-amber-900/10 px-3 py-2.5 space-y-1 text-xs">
              <p className="font-semibold text-foreground">
                Solde restant à régler : {formatEUR(laterAmount)}
              </p>
              {immediate ? (
                <p className="text-amber-800 font-medium">
                  <i className="fa-solid fa-triangle-exclamation mr-1" aria-hidden="true" />
                  À régler immédiatement (arrivée dans moins de 48 h).
                </p>
              ) : dueDate ? (
                <p className="text-muted-foreground">
                  Au plus tard le <strong>{formatDateFr(dueDate)}</strong> (48 h avant l&apos;arrivée).
                </p>
              ) : null}
              <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
            </div>
          ) : (
            <div className="rounded-xl bg-palm/10 px-3 py-2 text-center text-xs font-semibold text-palm">
              {isConfirmation
                ? settled
                  ? "Réservation soldée ✓"
                  : `Reste à payer : ${formatEUR(remainingAmount)}`
                : "Solde payé intégralement ✓"}
            </div>
          )}

          {/* Détail paiement sur le document de confirmation */}
          {isConfirmation && (
            <div className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
              <div className="flex justify-between gap-2 flex-wrap">
                <span>Montant déjà réglé</span>
                <span className="font-semibold text-foreground">{formatEUR(paid)}</span>
              </div>
              {!settled && (
                <div className="flex justify-between gap-2 flex-wrap">
                  <span>Reste à payer</span>
                  <span className="font-semibold text-foreground">{formatEUR(remainingAmount)}</span>
                </div>
              )}
              {!settled && dueDate && (
                <p className="text-muted-foreground italic">{BALANCE_NOTICE}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Coordonnées bancaires ────────────────────────────────────── */}
      {bank && (
        <div className="rounded-2xl border border-border bg-secondary/30 p-4 text-sm space-y-2 overflow-x-auto">
          <p className="font-semibold">
            <i className="fa-solid fa-building-columns mr-2 text-primary" aria-hidden="true" />
            Coordonnées bancaires pour le virement
          </p>
          <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
            {[
              ["Titulaire", bank.account_holder],
              ["Banque", bank.bank_name],
              ["IBAN", bank.iban],
              ["BIC", bank.bic],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-semibold break-all">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs font-medium text-primary">
            <i className="fa-solid fa-triangle-exclamation mr-1.5" aria-hidden="true" />
            Indiquez obligatoirement la référence{" "}
            <strong>{reservation.reference}</strong> dans le motif du virement.
          </p>
          <p className="text-xs text-muted-foreground">
            Après votre virement, envoyez le reçu par WhatsApp au{" "}
            <a href={WHATSAPP_LINK} className="font-semibold text-foreground underline-offset-2 hover:underline">
              {WHATSAPP_DISPLAY}
            </a>
            . Vous pouvez suivre l&apos;avancement de votre dossier sur la page{" "}
            <strong>Ma réservation</strong> avec votre référence et votre adresse e-mail.
          </p>
        </div>
      )}

      {/* ── Pied de page : tampon + signature ───────────────────────── */}
      <div className="mt-5 flex flex-wrap items-end justify-between gap-6 border-t border-border pt-5">
        <div className="relative shrink-0">
          <div className="flex size-24 sm:size-28 rotate-[-8deg] items-center justify-center rounded-full border-4 border-primary/70 text-center text-primary/80">
            <div className="flex size-20 sm:size-24 flex-col items-center justify-center rounded-full border border-dashed border-primary/50">
              <span className="font-display text-xs sm:text-sm leading-tight">{SITE_NAME}</span>
              <span className="mt-1 text-[8px] uppercase tracking-[0.2em]">Guadeloupe</span>
              <span className="mt-1 text-[8px] uppercase tracking-[0.14em]">Réservation</span>
            </div>
          </div>
        </div>
        <div className="text-right min-w-0">
          <p className="font-signature text-3xl sm:text-4xl leading-none text-foreground">Antilla Stay</p>
          <p className="mt-1 text-xs text-muted-foreground">Signature du gestionnaire</p>
        </div>
      </div>
    </div>
  );
}
