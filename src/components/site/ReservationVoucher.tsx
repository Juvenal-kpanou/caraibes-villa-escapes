import {
  SCHEDULE_LABEL,
  SITE_NAME,
  computeBreakdown,
  computeCommitment,
  paymentOptionLabel,
} from "@/lib/site";
import { STATUS_LABELS, formatDateFr, formatEUR } from "@/lib/villas";

export type VoucherReservation = {
  reference: string;
  guest_name: string;
  guest_email?: string;
  guest_phone?: string;
  guest_address?: string | null;
  guests: number;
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
  pricing_threshold?: number | null;
  villas?: { name: string; location: string; pricing_threshold?: number | null; capacity?: number | null } | null;
};

export function ReservationVoucher({
  reservation,
  kind,
}: {
  reservation: VoucherReservation;
  kind: "demande" | "confirmation";
}) {
  const commitment = computeCommitment(
    reservation.payment_option,
    Number(reservation.total_amount),
    Number(reservation.deposit),
  );
  const paid = Number(reservation.amount_paid);
  const remaining = Math.max(0, commitment - paid);
  const fullyPaid = remaining <= 0;

  const threshold    = reservation.villas?.pricing_threshold ?? reservation.pricing_threshold;
  const villaCapacity = (reservation.villas as { capacity?: number | null } | null | undefined)?.capacity;
  const cleaningFee   = Number(reservation.cleaning_fee ?? 0);
  const breakdown = computeBreakdown(
    Number(reservation.price_per_person),
    reservation.guests,
    reservation.nights,
    threshold,
    villaCapacity,
    cleaningFee,
  );

  return (
    <div className="rounded-3xl border border-border bg-card p-4 sm:p-6 shadow-soft print:border-0 print:shadow-none min-w-0 w-full overflow-hidden">
      {/* En-tête : Nom du site + Référence */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-display text-2xl break-words">{SITE_NAME}</p>
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground leading-relaxed">
            Justificatif de {kind === "demande" ? "demande de réservation" : "confirmation"}
          </p>
        </div>
        <div className="sm:text-right min-w-0">
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Référence</p>
          <p className="font-display text-lg sm:text-xl tracking-wider text-primary break-all">
            {reservation.reference}
          </p>
        </div>
      </div>

      {/* Corps : infos villa + détail montant */}
      <div className="flex flex-col gap-5 py-5 md:grid md:grid-cols-2 md:gap-6">
        {/* Colonne gauche : infos villa & client */}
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
            {reservation.guests} personne{reservation.guests > 1 ? "s" : ""} · {reservation.nights}{" "}
            nuit{reservation.nights > 1 ? "s" : ""}
          </p>
          <p className="text-xs text-muted-foreground">{SCHEDULE_LABEL}</p>
        </div>

        {/* Colonne droite : détail du montant */}
        <div className="space-y-2 rounded-2xl bg-secondary/50 p-4 sm:p-5 text-sm min-w-0 w-full">
          <p className="font-semibold">Détail du montant</p>
          {breakdown.hasSurcharge ? (
            <div className="space-y-1 text-xs text-muted-foreground border-b border-border/50 pb-2">
              <p className="break-words">
                {breakdown.standardGuests} pers. × {reservation.nights} nuit
                {reservation.nights > 1 ? "s" : ""} × {formatEUR(breakdown.standardPricePerPerson)}{" "}
                = <strong className="text-foreground">{formatEUR(breakdown.standardAmount)}</strong>
              </p>
              <p className="text-amber-800 font-medium break-words">
                + {breakdown.surchargedGuests} pers. × {reservation.nights} nuit
                {reservation.nights > 1 ? "s" : ""} × {formatEUR(breakdown.surchargedPricePerPerson)}{" "}
                (+15%) ={" "}
                <strong className="text-foreground">{formatEUR(breakdown.surchargeAmount)}</strong>
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground break-words">
              {reservation.guests} pers. × {reservation.nights} nuit
              {reservation.nights > 1 ? "s" : ""} × {formatEUR(Number(reservation.price_per_person))}
            </p>
          )}
          <div className="flex justify-between gap-2 flex-wrap text-muted-foreground">
            <span>Frais de ménage</span>
            <span>{formatEUR(breakdown.cleaningFee)}</span>
          </div>
          <div className="flex justify-between gap-2 flex-wrap border-t border-border pt-1.5 font-semibold">
            <span>Total séjour</span>
            <span>{formatEUR(breakdown.total)}</span>
          </div>
          <div className="flex justify-between gap-2 flex-wrap">
            <span className="text-muted-foreground">Caution</span>
            <span>{formatEUR(Number(reservation.deposit))}</span>
          </div>
          <div className="flex justify-between gap-2 flex-wrap">
            <span className="text-muted-foreground">Formule choisie</span>
            <span className="text-right">{paymentOptionLabel(reservation.payment_option)}</span>
          </div>
          <div className="flex justify-between gap-2 flex-wrap border-t border-border pt-2">
            <span className="text-muted-foreground">Montant déjà payé</span>
            <span className="font-semibold">{formatEUR(paid)}</span>
          </div>
          <div className="flex justify-between gap-2 flex-wrap">
            <span className="text-muted-foreground">Restant à payer</span>
            <span className="font-semibold">{formatEUR(remaining)}</span>
          </div>
          <p
            className={`mt-2 rounded-xl px-3 py-2 text-center text-sm font-semibold ${
              fullyPaid ? "bg-palm/15 text-palm" : "bg-sand/70 text-foreground"
            }`}
          >
            {fullyPaid
              ? "Solde payé intégralement"
              : `Solde restant : ${formatEUR(remaining)} — à régler sous 72h`}
          </p>
          <p className="text-center text-xs text-muted-foreground">
            Statut du dossier : {STATUS_LABELS[reservation.status] ?? reservation.status}
          </p>
        </div>
      </div>

      {/* Pied de page : tampon + signature */}
      <div className="mt-2 flex flex-wrap items-end justify-between gap-6 border-t border-border pt-5">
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
